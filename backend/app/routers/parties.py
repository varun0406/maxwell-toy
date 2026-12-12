from typing import List, Optional
from datetime import date
from decimal import Decimal
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import text, func
from sqlalchemy.orm import Session

from .. import models, schemas
from ..auth import get_current_user
from ..database import get_db
from ..paging import clamp_page, ilike_pattern

router = APIRouter(prefix="/parties", tags=["parties"])


def _get_party_or_404(party_id: int, db: Session) -> models.Party:
    party = (
        db.query(models.Party)
        .filter(models.Party.id == party_id)
        .first()
    )
    if not party:
        raise HTTPException(status_code=404, detail="Party not found")
    return party


@router.get("/", response_model=schemas.PaginatedResponse[schemas.PartyWithBalance])
def list_parties(
    skip: int = 0,
    limit: int = 50,
    search: str = "",
    unpaid_only: bool = False,
    agent: Optional[str] = None,
    sort: str = Query("name", pattern="^(name|name_desc|dues)$"),
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    skip, limit = clamp_page(skip, limit)
    search_filter = ilike_pattern(search)
    
    if sort == "dues" or (unpaid_only and sort not in ["name", "name_desc"]):
        order_sql = "CASE WHEN reminder_date IS NULL THEN 1 ELSE 0 END, reminder_date ASC NULLS LAST, outstanding DESC, name ASC"
    elif sort == "name_desc":
        order_sql = "name DESC"
    else:
        order_sql = "name ASC"

    rows = db.execute(text(f"""
        WITH i_agg AS (
            SELECT party_id, 
                   SUM(amount) AS total_invoiced,
                   SUM(balance_due) AS bills_outstanding,
                   MIN(COALESCE(due_date, invoice_date)) FILTER (WHERE is_paid = false AND balance_due > 0) AS oldest_due
            FROM invoices WHERE COALESCE(is_deleted, false) = false GROUP BY party_id
        ),
        p_agg AS (
            SELECT party_id, 
                   SUM(amount) AS total_paid,
                   SUM(unallocated) AS unallocated_payments
            FROM payments WHERE COALESCE(is_deleted, false) = false GROUP BY party_id
        ),
        j_agg AS (
            SELECT party_id, SUM(amount) AS total_journal
            FROM journal_entries WHERE COALESCE(is_deleted, false) = false GROUP BY party_id
        ),
        v_agg AS (
            SELECT vl.party_id, SUM(vl.debit - vl.credit) AS total_voucher_net
            FROM voucher_lines vl
            JOIN vouchers v ON v.id = vl.voucher_id
            WHERE v.status = 'POSTED' AND vl.party_id IS NOT NULL
            GROUP BY vl.party_id
        ),
        j_unalloc AS (
            SELECT party_id, 
                   SUM(ABS(amount) - COALESCE((SELECT SUM(allocated_amount) FROM payment_allocations WHERE journal_id = j.id), 0)) AS unallocated_journals
            FROM journal_entries j
            WHERE amount < 0 AND COALESCE(is_deleted, false) = false GROUP BY party_id
        ),
        filtered AS (
            SELECT
                p.id,
                p.name,
                p.phone,
                p.email,
                p.agent_name,
                p.billing_address_line1,
                p.billing_address_line2,
                p.billing_address_line3,
                p.billing_city,
                p.shipping_address_line1,
                p.shipping_address_line2,
                p.shipping_address_line3,
                p.shipping_city,
                p.area,
                p.gstin,
                p.notes,
                p.reminder_date,
                p.is_active,
                p.created_at,
                p.busy_closing_balance,
                COALESCE(i_agg.total_invoiced, 0) AS total_invoiced,
                COALESCE(p_agg.total_paid, 0) AS total_paid,
                COALESCE(j_agg.total_journal, 0) + COALESCE(v_agg.total_voucher_net, 0) AS total_journal,
                (COALESCE(i_agg.total_invoiced, 0) + COALESCE(j_agg.total_journal, 0) - COALESCE(p_agg.total_paid, 0) + COALESCE(v_agg.total_voucher_net, 0)) AS outstanding,
                COALESCE(i_agg.bills_outstanding, 0) AS bills_outstanding,
                COALESCE(p_agg.unallocated_payments, 0) + COALESCE(j_unalloc.unallocated_journals, 0) AS unallocated_payments,
                EXTRACT(DAY FROM (CURRENT_TIMESTAMP - i_agg.oldest_due)) AS overdue_days
            FROM parties p
            LEFT JOIN i_agg ON i_agg.party_id = p.id
            LEFT JOIN p_agg ON p_agg.party_id = p.id
            LEFT JOIN j_agg ON j_agg.party_id = p.id
            LEFT JOIN v_agg ON v_agg.party_id = p.id
            LEFT JOIN j_unalloc ON j_unalloc.party_id = p.id
                WHERE COALESCE(p.is_active, true) = true
              AND (
                    :search IS NULL
                      OR p.name ILIKE :search ESCAPE '\\'
                      OR COALESCE(p.phone, '') ILIKE :search ESCAPE '\\'
                      OR COALESCE(p.email, '') ILIKE :search ESCAPE '\\'
                      OR COALESCE(p.area, '') ILIKE :search ESCAPE '\\'
                      OR COALESCE(p.agent_name, '') ILIKE :search ESCAPE '\\'
                      OR COALESCE(p.billing_city, '') ILIKE :search ESCAPE '\\'
                      OR COALESCE(p.shipping_city, '') ILIKE :search ESCAPE '\\'
                      OR COALESCE(p.gstin, '') ILIKE :search ESCAPE '\\'
              )
              AND (:agent IS NULL OR p.agent_name = :agent)
              AND (
                    :unpaid_only = false
                      OR ABS(COALESCE(i_agg.total_invoiced, 0) + COALESCE(j_agg.total_journal, 0) - COALESCE(p_agg.total_paid, 0)) > 0.01
                      OR ABS(COALESCE(i_agg.bills_outstanding, 0)) > 0.01
                      OR ABS(COALESCE(p_agg.unallocated_payments, 0)) > 0.01
              )
        )
        SELECT *, COUNT(*) OVER() AS total_count
        FROM filtered
        ORDER BY {order_sql}
        LIMIT :limit OFFSET :skip
    """), {
        "search": search_filter,
        "unpaid_only": unpaid_only,
        "agent": agent,
        "skip": skip,
        "limit": limit,
    }).fetchall()

    total = rows[0].total_count if rows else 0

    result = [
        schemas.PartyWithBalance(
            id=row.id,
            name=row.name,
            phone=row.phone,
            email=row.email,
            agent_name=row.agent_name,
            billing_address_line1=row.billing_address_line1,
            billing_address_line2=row.billing_address_line2,
            billing_address_line3=row.billing_address_line3,
            billing_city=row.billing_city,
            shipping_address_line1=row.shipping_address_line1,
            shipping_address_line2=row.shipping_address_line2,
            shipping_address_line3=row.shipping_address_line3,
            shipping_city=row.shipping_city,
            area=row.area,
            gstin=row.gstin,
            notes=row.notes,
            reminder_date=row.reminder_date,
            is_active=row.is_active,
            created_at=row.created_at,
            total_invoiced=row.total_invoiced,
            total_paid=row.total_paid,
            total_journal=row.total_journal,
            outstanding=row.outstanding,
            bills_outstanding=row.bills_outstanding,
            unallocated_payments=row.unallocated_payments,
            overdue_days=int(row.overdue_days) if row.overdue_days is not None else 0,
        )
        for row in rows
    ]

    return schemas.PaginatedResponse(
        items=result,
        total=total,
        skip=skip,
        limit=limit,
    )


@router.post("/", response_model=schemas.PartyOut, status_code=201)
def create_party(
    payload: schemas.PartyCreate,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    party = models.Party(**payload.model_dump(), created_by=current_user.id)
    db.add(party)
    db.commit()
    db.refresh(party)
    return party


@router.get("/{party_id}", response_model=schemas.PartyWithBalance)
def get_party(
    party_id: int,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    row = db.execute(text("""
        SELECT
            p.id,
            p.name,
            p.phone,
            p.email,
            p.agent_name,
            p.billing_address_line1,
            p.billing_address_line2,
            p.billing_address_line3,
            p.billing_city,
            p.shipping_address_line1,
            p.shipping_address_line2,
            p.shipping_address_line3,
            p.shipping_city,
            p.area,
            p.gstin,
            p.notes,
            p.reminder_date,
            p.is_active,
            p.created_at,
            COALESCE((SELECT SUM(amount) FROM invoices WHERE party_id = p.id AND COALESCE(is_deleted, false) = false), 0) AS total_invoiced,
            COALESCE((SELECT SUM(amount) FROM payments WHERE party_id = p.id AND COALESCE(is_deleted, false) = false), 0) AS total_paid,
            COALESCE((SELECT SUM(amount) FROM journal_entries WHERE party_id = p.id AND COALESCE(is_deleted, false) = false), 0) +
            COALESCE((SELECT SUM(vl.debit - vl.credit) FROM voucher_lines vl JOIN vouchers v ON v.id = vl.voucher_id WHERE vl.party_id = p.id AND v.status = 'POSTED'), 0) AS total_journal,
            
            COALESCE((SELECT SUM(balance_due) FROM invoices WHERE party_id = p.id AND COALESCE(is_deleted, false) = false), 0) AS bills_outstanding,
            COALESCE((SELECT SUM(unallocated) FROM payments WHERE party_id = p.id AND COALESCE(is_deleted, false) = false), 0) +
            COALESCE((SELECT SUM(ABS(amount) - COALESCE((SELECT SUM(allocated_amount) FROM payment_allocations WHERE journal_id = j.id), 0)) FROM journal_entries j WHERE party_id = p.id AND amount < 0 AND COALESCE(is_deleted, false) = false), 0) AS unallocated_payments
        FROM parties p
        WHERE p.id = :party_id
    """), {"party_id": party_id}).fetchone()

    if not row:
        raise HTTPException(status_code=404, detail="Party not found")

    outstanding = row.total_invoiced + row.total_journal - row.total_paid
    return schemas.PartyWithBalance(
        id=row.id,
        name=row.name,
        phone=row.phone,
        email=row.email,
        agent_name=row.agent_name,
        billing_address_line1=row.billing_address_line1,
        billing_address_line2=row.billing_address_line2,
        billing_address_line3=row.billing_address_line3,
        billing_city=row.billing_city,
        shipping_address_line1=row.shipping_address_line1,
        shipping_address_line2=row.shipping_address_line2,
        shipping_address_line3=row.shipping_address_line3,
        shipping_city=row.shipping_city,
        area=row.area,
        gstin=row.gstin,
        notes=row.notes,
        reminder_date=row.reminder_date,
        is_active=row.is_active,
        created_at=row.created_at,
        total_invoiced=row.total_invoiced,
        total_paid=row.total_paid,
        total_journal=row.total_journal,
        outstanding=outstanding,
        bills_outstanding=row.bills_outstanding,
        unallocated_payments=row.unallocated_payments,
    )


@router.put("/{party_id}", response_model=schemas.PartyOut)
def update_party(
    party_id: int,
    payload: schemas.PartyUpdate,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    party = _get_party_or_404(party_id, db)
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(party, field, value)
    db.commit()
    db.refresh(party)
    return party


@router.delete("/{party_id}", status_code=204)
def delete_party(
    party_id: int,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    party = _get_party_or_404(party_id, db)
    party.is_active = False   # soft delete
    db.commit()


@router.get("/{party_id}/ledger", response_model=List[schemas.LedgerEntry])
def party_ledger(
    party_id: int,
    from_date: Optional[date] = None,
    to_date: Optional[date] = None,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    # Verify party exists
    _get_party_or_404(party_id, db)

    # SQL UNION ALL + window SUM() OVER() for running balance.
    # Replaces loading all ORM objects into Python, sorting in Python,
    # and computing running balance in Python — all done in a single DB query.
    rows = db.execute(text("""
        WITH ledger_raw AS (
            SELECT
                'invoice'           AS type,
                id                  AS record_id,
                invoice_date        AS date,
                invoice_number      AS reference,
                amount              AS amount,
                balance_due         AS balance_due,
                description         AS description
            FROM invoices
            WHERE party_id = :party_id AND is_deleted = false

            UNION ALL

            SELECT
                'payment'               AS type,
                id                      AS record_id,
                payment_date            AS date,
                'PMT-' || id::text      AS reference,
                -amount                 AS amount,
                NULL                    AS balance_due,
                NULL                    AS description
            FROM payments
            WHERE party_id = :party_id AND is_deleted = false

            UNION ALL

            SELECT
                'journal'               AS type,
                id                      AS record_id,
                entry_date              AS date,
                'JNL-' || id::text      AS reference,
                amount                  AS amount,
                NULL                    AS balance_due,
                description             AS description
            FROM journal_entries
            WHERE party_id = :party_id AND is_deleted = false
        ),
        with_balance AS (
            SELECT
                type,
                record_id,
                date,
                reference,
                amount,
                balance_due,
                description,
                SUM(amount) OVER (ORDER BY date, reference ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS running_balance
            FROM ledger_raw
        )
        SELECT *
        FROM with_balance
        WHERE (:from_date IS NULL OR date::date >= :from_date)
          AND (:to_date IS NULL OR date::date <= :to_date)
        ORDER BY date DESC, reference DESC
    """), {"party_id": party_id, "from_date": from_date, "to_date": to_date}).fetchall()

    return [
        schemas.LedgerEntry(
            type=row.type,
            record_id=row.record_id,
            date=row.date,
            reference=row.reference,
            amount=row.amount,
            balance_due=row.balance_due,
            running_balance=row.running_balance,
            description=row.description,
        )
        for row in rows
    ]


@router.post("/{party_id}/journal", response_model=schemas.JournalEntryOut, status_code=status.HTTP_201_CREATED)
def create_journal_entry(
    party_id: int,
    entry_in: schemas.JournalEntryCreate,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    party = _get_party_or_404(party_id, db)
    amt = Decimal(str(entry_in.amount))

    linked_invoice = None
    if entry_in.invoice_id is not None:
        linked_invoice = (
            db.query(models.Invoice)
            .filter(
                models.Invoice.id == entry_in.invoice_id,
                models.Invoice.party_id == party.id,
                models.Invoice.is_deleted == False,
            )
            .first()
        )
        if not linked_invoice:
            raise HTTPException(status_code=404, detail="Linked invoice not found for this party")
        if amt < 0 and abs(amt) > Decimal(str(linked_invoice.balance_due)):
            raise HTTPException(
                status_code=400,
                detail=f"Discount amount ({abs(amt)}) exceeds invoice balance due ({linked_invoice.balance_due})",
            )

    db_entry = models.JournalEntry(
        party_id=party.id,
        created_by=current_user.id,
        amount=amt,
        contra_amount=abs(amt),
        account_id=entry_in.account_id,
        entry_date=entry_in.entry_date,
        description=entry_in.description,
    )
    db.add(db_entry)
    db.flush()

    if linked_invoice is not None and amt != 0:
        abs_amt = abs(amt)
        db.add(models.PaymentAllocation(
            journal_id=db_entry.id,
            invoice_id=linked_invoice.id,
            allocated_amount=abs_amt,
        ))
        if amt < 0:
            # Discount / Credit: reduces invoice balance_due
            linked_invoice.balance_due = Decimal(str(linked_invoice.balance_due)) - abs_amt
            if linked_invoice.balance_due <= 0:
                linked_invoice.balance_due = Decimal("0")
                linked_invoice.is_paid = True
        else:
            # Charge / Debit: increases invoice balance_due
            linked_invoice.balance_due = Decimal(str(linked_invoice.balance_due)) + abs_amt
            linked_invoice.is_paid = False

    db.commit()
    db.refresh(db_entry)
    
    result = schemas.JournalEntryOut.model_validate(db_entry)
    if db_entry.account_master:
        result.account_name = db_entry.account_master.name
    return result


@router.delete("/journal/{journal_id}", status_code=204)
def delete_journal(
    journal_id: int,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    jnl = (
        db.query(models.JournalEntry)
        .filter(
            models.JournalEntry.id == journal_id,
            models.JournalEntry.created_by == current_user.id,
            models.JournalEntry.is_deleted == False,
        )
        .first()
    )
    if not jnl:
        raise HTTPException(status_code=404, detail="Journal entry not found")

    # Reverse any bill allocations linked to this journal entry
    allocs = (
        db.query(models.PaymentAllocation)
        .filter(models.PaymentAllocation.journal_id == jnl.id)
        .all()
    )
    jnl_amt = Decimal(str(jnl.amount))
    for alloc in allocs:
        inv = db.query(models.Invoice).filter(models.Invoice.id == alloc.invoice_id).first()
        if inv:
            alloc_val = Decimal(str(alloc.allocated_amount))
            if jnl_amt < 0:
                inv.balance_due = Decimal(str(inv.balance_due)) + alloc_val
                if inv.balance_due > 0:
                    inv.is_paid = False
            else:
                inv.balance_due = max(Decimal("0"), Decimal(str(inv.balance_due)) - alloc_val)
                inv.is_paid = inv.balance_due <= 0
        db.delete(alloc)

    jnl.is_deleted = True
    db.commit()
    return None


def _reverse_journal_allocations(jnl: models.JournalEntry, db: Session) -> None:
    """Restore invoice balance_due for any PaymentAllocation linked to this JournalEntry."""
    allocs = (
        db.query(models.PaymentAllocation)
        .filter(models.PaymentAllocation.journal_id == jnl.id)
        .all()
    )
    jnl_amt = Decimal(str(jnl.amount))
    for alloc in allocs:
        inv = db.query(models.Invoice).filter(models.Invoice.id == alloc.invoice_id).first()
        if inv:
            alloc_val = Decimal(str(alloc.allocated_amount))
            if jnl_amt < 0:
                inv.balance_due = Decimal(str(inv.balance_due)) + alloc_val
                if inv.balance_due > 0:
                    inv.is_paid = False
            else:
                inv.balance_due = max(Decimal("0"), Decimal(str(inv.balance_due)) - alloc_val)
                inv.is_paid = inv.balance_due <= 0
        db.delete(alloc)


@router.get("/journal/{journal_id}")
def get_journal_entry(
    journal_id: int,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    jnl = (
        db.query(models.JournalEntry)
        .filter(models.JournalEntry.id == journal_id, models.JournalEntry.is_deleted == False)
        .first()
    )
    if not jnl:
        raise HTTPException(status_code=404, detail="Journal entry not found")
    alloc = (
        db.query(models.PaymentAllocation)
        .filter(models.PaymentAllocation.journal_id == jnl.id)
        .first()
    )
    return {
        "id": jnl.id,
        "party_id": jnl.party_id,
        "account_id": jnl.account_id,
        "amount": float(jnl.amount),
        "entry_date": jnl.entry_date,
        "description": jnl.description,
        "invoice_id": alloc.invoice_id if alloc else None,
    }


@router.put("/journal/{journal_id}", response_model=schemas.JournalEntryOut)
def update_journal_entry(
    journal_id: int,
    payload: schemas.JournalEntryUpdate,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    jnl = (
        db.query(models.JournalEntry)
        .filter(models.JournalEntry.id == journal_id, models.JournalEntry.is_deleted == False)
        .first()
    )
    if not jnl:
        raise HTTPException(status_code=404, detail="Journal entry not found")

    # Reverse existing bill allocations before applying updated values
    _reverse_journal_allocations(jnl, db)
    db.flush()

    new_amt = Decimal(str(payload.amount)) if payload.amount is not None else Decimal(str(jnl.amount))
    if payload.entry_date is not None:
        jnl.entry_date = payload.entry_date
    if payload.account_id is not None:
        jnl.account_id = payload.account_id
    elif "account_id" in payload.model_fields_set:
        jnl.account_id = None
    if payload.description is not None:
        jnl.description = payload.description
    jnl.amount = new_amt
    jnl.contra_amount = abs(new_amt)

    if payload.invoice_id is not None and new_amt != 0:
        linked_invoice = (
            db.query(models.Invoice)
            .filter(
                models.Invoice.id == payload.invoice_id,
                models.Invoice.party_id == jnl.party_id,
                models.Invoice.is_deleted == False,
            )
            .first()
        )
        if not linked_invoice:
            raise HTTPException(status_code=404, detail="Linked invoice not found for this party")
        abs_amt = abs(new_amt)
        if new_amt < 0 and abs_amt > Decimal(str(linked_invoice.balance_due)):
            raise HTTPException(
                status_code=400,
                detail=f"Discount amount ({abs_amt}) exceeds invoice balance due ({linked_invoice.balance_due})",
            )
        db.add(models.PaymentAllocation(
            journal_id=jnl.id,
            invoice_id=linked_invoice.id,
            allocated_amount=abs_amt,
        ))
        if new_amt < 0:
            linked_invoice.balance_due = Decimal(str(linked_invoice.balance_due)) - abs_amt
            if linked_invoice.balance_due <= 0:
                linked_invoice.balance_due = Decimal("0")
                linked_invoice.is_paid = True
        else:
            linked_invoice.balance_due = Decimal(str(linked_invoice.balance_due)) + abs_amt
            linked_invoice.is_paid = False

    db.commit()
    db.refresh(jnl)
    result = schemas.JournalEntryOut.model_validate(jnl)
    if jnl.account_master:
        result.account_name = jnl.account_master.name
    return result


@router.post("/journal/{journal_id}/reverse", response_model=schemas.JournalEntryOut, status_code=status.HTTP_201_CREATED)
def reverse_journal_entry(
    journal_id: int,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Create an offsetting counter-entry and restore any linked invoice balance_due."""
    from datetime import datetime, timezone
    jnl = (
        db.query(models.JournalEntry)
        .filter(models.JournalEntry.id == journal_id, models.JournalEntry.is_deleted == False)
        .first()
    )
    if not jnl:
        raise HTTPException(status_code=404, detail="Journal entry not found")

    _reverse_journal_allocations(jnl, db)

    rev = models.JournalEntry(
        party_id=jnl.party_id,
        account_id=jnl.account_id,
        created_by=current_user.id,
        amount=-Decimal(str(jnl.amount)),
        contra_amount=abs(Decimal(str(jnl.amount))),
        entry_date=datetime.now(timezone.utc),
        description=f"Reversal of JRN-{jnl.id}: {jnl.description or ''}".strip(),
    )
    db.add(rev)
    db.commit()
    db.refresh(rev)
    result = schemas.JournalEntryOut.model_validate(rev)
    if rev.account_master:
        result.account_name = rev.account_master.name
    return result


@router.get("/{party_id}/unallocated-credits")
def list_unallocated_credits(
    party_id: int,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Return unallocated credit JournalEntry items (e.g. Sale Returns, Credit Notes) for a party."""
    _get_party_or_404(party_id, db)
    rows = db.execute(text("""
        SELECT
            j.id,
            ABS(j.amount) AS total_credit,
            COALESCE((SELECT SUM(allocated_amount) FROM payment_allocations WHERE journal_id = j.id), 0) AS allocated_amount,
            ABS(j.amount) - COALESCE((SELECT SUM(allocated_amount) FROM payment_allocations WHERE journal_id = j.id), 0) AS unallocated,
            j.entry_date,
            j.description
        FROM journal_entries j
        WHERE j.party_id = :party_id
          AND j.amount < 0
          AND COALESCE(j.is_deleted, false) = false
          AND (ABS(j.amount) - COALESCE((SELECT SUM(allocated_amount) FROM payment_allocations WHERE journal_id = j.id), 0)) > 0.01
        ORDER BY j.entry_date ASC, j.id ASC
    """), {"party_id": party_id}).fetchall()

    return [
        {
            "id": r.id,
            "amount": float(r.total_credit),
            "allocated_amount": float(r.allocated_amount),
            "unallocated": float(r.unallocated),
            "entry_date": r.entry_date,
            "description": r.description,
        }
        for r in rows
    ]


@router.post("/journal/{journal_id}/allocate")
def allocate_journal_credit(
    journal_id: int,
    allocations: List[schemas.AllocationCreate],
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Allocate an unallocated credit JournalEntry (e.g. Sale Return) against pending invoices."""
    jnl = (
        db.query(models.JournalEntry)
        .filter(
            models.JournalEntry.id == journal_id,
            models.JournalEntry.is_deleted == False,
        )
        .first()
    )
    if not jnl:
        raise HTTPException(status_code=404, detail="Journal entry not found")
    if Decimal(str(jnl.amount)) >= 0:
        raise HTTPException(status_code=400, detail="Only credit journal entries (amount < 0) can be allocated")

    already_allocated = Decimal(str(
        db.query(func.coalesce(func.sum(models.PaymentAllocation.allocated_amount), 0))
        .filter(models.PaymentAllocation.journal_id == jnl.id)
        .scalar() or 0
    ))
    remaining = abs(Decimal(str(jnl.amount))) - already_allocated

    invoice_ids = [a.invoice_id for a in allocations]
    invoices_map = {
        inv.id: inv
        for inv in db.query(models.Invoice)
        .filter(
            models.Invoice.id.in_(invoice_ids),
            models.Invoice.party_id == jnl.party_id,
            models.Invoice.is_deleted == False,
        )
        .all()
    }

    for alloc in allocations:
        amt = Decimal(str(alloc.allocated_amount))
        if amt <= 0:
            continue
        if remaining < amt:
            raise HTTPException(status_code=400, detail="Allocations exceed remaining unallocated credit")

        invoice = invoices_map.get(alloc.invoice_id)
        if not invoice:
            raise HTTPException(status_code=404, detail=f"Invoice {alloc.invoice_id} not found")
        if Decimal(str(invoice.balance_due)) < amt:
            raise HTTPException(
                status_code=400,
                detail=f"Allocation exceeds balance due for invoice {alloc.invoice_id}",
            )

        db.add(models.PaymentAllocation(
            journal_id=jnl.id,
            invoice_id=invoice.id,
            allocated_amount=amt,
        ))
        remaining -= amt
        invoice.balance_due = Decimal(str(invoice.balance_due)) - amt
        if invoice.balance_due <= 0:
            invoice.balance_due = Decimal("0")
            invoice.is_paid = True

    db.commit()
    return {
        "journal_id": jnl.id,
        "remaining_unallocated": float(remaining),
    }


# ── Party Item Rates ─────────────────────────────────────────────────────────

@router.get("/{party_id}/item-rates")
def party_item_rates(
    party_id: int,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Return all items sold to a party with last sale date and rate."""
    _get_party_or_404(party_id, db)
    rows = db.execute(text("""
        SELECT
            ii.item_name,
            MAX(i.invoice_date)                                          AS last_date,
            (SELECT ii2.rate
             FROM invoice_items ii2
             JOIN invoices i2 ON i2.id = ii2.invoice_id
             WHERE ii2.item_name = ii.item_name
               AND i2.party_id   = :party_id
               AND COALESCE(i2.is_deleted, false) = false
             ORDER BY i2.invoice_date DESC
             LIMIT 1)                                                    AS last_rate,
            SUM(ii.meter)                                                AS total_meter,
            SUM(ii.total)                                                AS total_amount,
            COUNT(DISTINCT i.id)                                         AS invoice_count
        FROM invoice_items ii
        JOIN invoices i ON i.id = ii.invoice_id
        WHERE i.party_id = :party_id
          AND COALESCE(i.is_deleted, false) = false
        GROUP BY ii.item_name
        ORDER BY last_date DESC
    """), {"party_id": party_id}).fetchall()

    return [
        {
            "item_name": r.item_name,
            "last_date": str(r.last_date) if r.last_date else None,
            "last_rate": float(r.last_rate) if r.last_rate else 0,
            "total_meter": float(r.total_meter) if r.total_meter else 0,
            "total_amount": float(r.total_amount) if r.total_amount else 0,
            "invoice_count": r.invoice_count,
        }
        for r in rows
    ]


@router.get("/{party_id}/item-rates/{item_name}")
def party_item_history(
    party_id: int,
    item_name: str,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Return full sales history for a specific item sold to a party."""
    _get_party_or_404(party_id, db)
    rows = db.execute(text("""
        SELECT
            i.invoice_number,
            i.invoice_date,
            ii.meter,
            ii.rate,
            ii.total
        FROM invoice_items ii
        JOIN invoices i ON i.id = ii.invoice_id
        WHERE i.party_id  = :party_id
          AND ii.item_name = :item_name
          AND COALESCE(i.is_deleted, false) = false
        ORDER BY i.invoice_date DESC
    """), {"party_id": party_id, "item_name": item_name}).fetchall()

    return [
        {
            "invoice_number": r.invoice_number,
            "invoice_date": str(r.invoice_date) if r.invoice_date else None,
            "meter": float(r.meter) if r.meter else 0,
            "rate": float(r.rate) if r.rate else 0,
            "total": float(r.total) if r.total else 0,
        }
        for r in rows
    ]
