import base64
import json
import os
from datetime import datetime, timezone
from difflib import SequenceMatcher
from typing import List, Optional
import httpx
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from pydantic import BaseModel
from sqlalchemy.orm import Session, joinedload

from .. import models, schemas
from ..auth import get_current_user
from ..config import settings
from ..database import get_db

router = APIRouter(prefix="/challans", tags=["challans"])


class ChallanCreate(BaseModel):
    image_url: str
    party_id: Optional[int] = None
    party_name: Optional[str] = None
    challan_number: Optional[str] = None
    notes: Optional[str] = None


class ChallanOut(BaseModel):
    id: int
    challan_number: Optional[str] = None
    party_id: Optional[int] = None
    party_name: Optional[str] = None
    image_url: str
    notes: Optional[str] = None
    status: str
    invoice_id: Optional[int] = None
    invoice_number: Optional[str] = None
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class ChallanListResponse(BaseModel):
    items: List[ChallanOut]
    total: int
    pending_count: int
    invoiced_count: int


@router.get("/", response_model=ChallanListResponse)
def list_challans(
    status: Optional[str] = "ALL",  # PENDING | INVOICED | ALL
    party_id: Optional[int] = None,
    search: Optional[str] = None,
    skip: int = 0,
    limit: int = 100,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    query = (
        db.query(models.DeliveryChallan)
        .options(
            joinedload(models.DeliveryChallan.party),
            joinedload(models.DeliveryChallan.invoice),
        )
    )

    if status and status.upper() in ("PENDING", "INVOICED"):
        query = query.filter(models.DeliveryChallan.status == status.upper())

    if party_id:
        query = query.filter(models.DeliveryChallan.party_id == party_id)

    if search:
        search_pattern = f"%{search}%"
        query = query.filter(
            (models.DeliveryChallan.party_name.ilike(search_pattern))
            | (models.DeliveryChallan.challan_number.ilike(search_pattern))
            | (models.DeliveryChallan.notes.ilike(search_pattern))
        )

    # Calculate pending and invoiced counts
    pending_count = (
        db.query(models.DeliveryChallan)
        .filter(models.DeliveryChallan.status == "PENDING")
        .count()
    )
    invoiced_count = (
        db.query(models.DeliveryChallan)
        .filter(models.DeliveryChallan.status == "INVOICED")
        .count()
    )

    total = query.count()
    challans = (
        query.order_by(models.DeliveryChallan.created_at.desc(), models.DeliveryChallan.id.desc())
        .offset(skip)
        .limit(limit)
        .all()
    )

    results = []
    for c in challans:
        resolved_party_name = c.party_name or (c.party.name if c.party else None)
        resolved_invoice_num = c.invoice.invoice_number if c.invoice else None
        results.append(
            ChallanOut(
                id=c.id,
                challan_number=c.challan_number,
                party_id=c.party_id,
                party_name=resolved_party_name,
                image_url=c.image_url,
                notes=c.notes,
                status=c.status,
                invoice_id=c.invoice_id,
                invoice_number=resolved_invoice_num,
                created_at=c.created_at,
                updated_at=c.updated_at,
            )
        )

    return ChallanListResponse(
        items=results,
        total=total,
        pending_count=pending_count,
        invoiced_count=invoiced_count,
    )


@router.post("/", response_model=ChallanOut)
def create_challan(
    payload: ChallanCreate,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    party_name = payload.party_name
    if payload.party_id and not party_name:
        party = db.query(models.Party).filter(models.Party.id == payload.party_id).first()
        if party:
            party_name = party.name

    # Auto-generate challan number if not provided
    challan_num = payload.challan_number
    if not challan_num:
        count = db.query(models.DeliveryChallan).count() + 1
        challan_num = f"DC-{count:04d}"

    challan = models.DeliveryChallan(
        challan_number=challan_num,
        party_id=payload.party_id,
        party_name=party_name,
        image_url=payload.image_url,
        notes=payload.notes,
        status="PENDING",
        created_by=current_user.id,
    )
    db.add(challan)
    db.commit()
    db.refresh(challan)

    return ChallanOut(
        id=challan.id,
        challan_number=challan.challan_number,
        party_id=challan.party_id,
        party_name=challan.party_name,
        image_url=challan.image_url,
        notes=challan.notes,
        status=challan.status,
        invoice_id=challan.invoice_id,
        invoice_number=None,
        created_at=challan.created_at,
        updated_at=challan.updated_at,
    )


@router.post("/{challan_id}/link", response_model=ChallanOut)
def link_challan_to_invoice(
    challan_id: int,
    invoice_id: int = Query(...),
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    challan = (
        db.query(models.DeliveryChallan)
        .filter(models.DeliveryChallan.id == challan_id)
        .first()
    )
    if not challan:
        raise HTTPException(status_code=404, detail="Challan not found")

    invoice = db.query(models.Invoice).filter(models.Invoice.id == invoice_id).first()
    if not invoice:
        raise HTTPException(status_code=404, detail="Invoice not found")

    challan.invoice_id = invoice.id
    challan.status = "INVOICED"
    if not invoice.delivery_challan_url:
        invoice.delivery_challan_url = challan.image_url

    db.commit()
    db.refresh(challan)

    return ChallanOut(
        id=challan.id,
        challan_number=challan.challan_number,
        party_id=challan.party_id,
        party_name=challan.party_name or (challan.party.name if challan.party else None),
        image_url=challan.image_url,
        notes=challan.notes,
        status=challan.status,
        invoice_id=challan.invoice_id,
        invoice_number=invoice.invoice_number,
        created_at=challan.created_at,
        updated_at=challan.updated_at,
    )


@router.delete("/{challan_id}")
def delete_challan(
    challan_id: int,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    challan = (
        db.query(models.DeliveryChallan)
        .filter(models.DeliveryChallan.id == challan_id)
        .first()
    )
    if not challan:
        raise HTTPException(status_code=404, detail="Challan not found")

    db.delete(challan)
    db.commit()
    return {"status": "success", "deleted_id": challan_id}


def _fuzzy_score(query: str, target: str) -> float:
    """Fast local similarity score (0..100) combining sequence ratio & token overlap."""
    q = " ".join((query or "").lower().split())
    t = " ".join((target or "").lower().split())
    if not q or not t:
        return 0.0
    if q == t:
        return 100.0
    seq = SequenceMatcher(None, q, t).ratio() * 100.0
    q_tokens = set(q.replace("(", " ").replace(")", " ").replace("-", " ").split())
    t_tokens = set(t.replace("(", " ").replace(")", " ").replace("-", " ").split())
    if q_tokens and t_tokens:
        overlap = len(q_tokens & t_tokens) / max(len(q_tokens), 1) * 100.0
        if q in t:
            overlap = max(overlap, 88.0)
        return max(seq, overlap * 0.9 + seq * 0.1)
    return seq


@router.post("/scan")
async def scan_challan(
    file: Optional[UploadFile] = File(None),
    image_url: Optional[str] = Form(None),
    hd: bool = Form(False),
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    Cost-effective (< ₹0.10/scan) AI Delivery Challan scanner using Gemini Flash-Lite + local DB matching.
    Accepts either an uploaded image file or an existing image_url.
    """
    api_key = settings.GEMINI_API_KEY or os.getenv("GEMINI_API_KEY", "")
    if not api_key:
        raise HTTPException(
            status_code=503,
            detail="GEMINI_API_KEY is not configured on the server.",
        )

    if file is None and not image_url:
        raise HTTPException(status_code=400, detail="Provide either a challan image file or image_url.")

    mime_type = "image/jpeg"
    if file is not None:
        img_bytes = await file.read()
        if file.content_type and file.content_type.startswith("image/"):
            mime_type = file.content_type
    else:
        async with httpx.AsyncClient(timeout=20.0) as http:
            resp = await http.get(image_url)
            if resp.status_code != 200:
                raise HTTPException(status_code=400, detail="Could not fetch challan image from URL.")
            img_bytes = resp.content
            ct = resp.headers.get("content-type", "")
            if ct.startswith("image/"):
                mime_type = ct.split(";")[0]

    if not img_bytes:
        raise HTTPException(status_code=400, detail="Empty image provided.")

    model = "gemini-2.5-flash" if hd else (settings.GEMINI_SCAN_MODEL or "gemini-2.5-flash-lite")
    b64_img = base64.b64encode(img_bytes).decode("ascii")

    prompt = (
        "Read this textile delivery challan / dispatch slip image carefully. "
        "A challan often has MULTIPLE item rows. Extract EVERY single fabric/item row separately as its own object in items[] "
        "(do not merge or skip rows), with raw_item_name, meter (numeric quantity/meters), and rate (0 if blank/not printed). "
        "Also extract raw_party_name, challan_number, and challan_date. Return JSON only."
    )

    gemini_payload = {
        "contents": [
            {
                "parts": [
                    {"text": prompt},
                    {"inline_data": {"mime_type": mime_type, "data": b64_img}},
                ]
            }
        ],
        "generationConfig": {
            "temperature": 0.1,
            "responseMimeType": "application/json",
            "responseSchema": {
                "type": "OBJECT",
                "properties": {
                    "raw_party_name": {"type": "STRING", "nullable": True},
                    "challan_number": {"type": "STRING", "nullable": True},
                    "challan_date": {"type": "STRING", "nullable": True},
                    "items": {
                        "type": "ARRAY",
                        "items": {
                            "type": "OBJECT",
                            "properties": {
                                "raw_item_name": {"type": "STRING"},
                                "meter": {"type": "NUMBER"},
                                "rate": {"type": "NUMBER"},
                            },
                            "required": ["raw_item_name", "meter", "rate"],
                        },
                    },
                },
                "required": ["items"],
            },
        },
    }

    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
    async with httpx.AsyncClient(timeout=35.0) as http:
        g_resp = await http.post(url, json=gemini_payload)
        if g_resp.status_code != 200:
            raise HTTPException(
                status_code=502,
                detail=f"AI scan failed ({g_resp.status_code}): {g_resp.text[:200]}",
            )
        g_data = g_resp.json()

    try:
        raw_text = g_data["candidates"][0]["content"]["parts"][0]["text"]
        parsed = json.loads(raw_text)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Failed to parse AI response: {exc}")

    raw_party = (parsed.get("raw_party_name") or "").strip()
    raw_items = parsed.get("items") or []

    # 1. Local fuzzy match against active Parties (₹0 cost)
    suggested_parties = []
    if raw_party:
        all_parties = db.query(models.Party).filter(models.Party.is_active == True).all()
        scored_parties = []
        for p in all_parties:
            score = _fuzzy_score(raw_party, p.name)
            if score >= 35:
                scored_parties.append({
                    "id": p.id,
                    "name": p.name,
                    "billing_city": p.billing_city,
                    "phone": p.phone,
                    "score": round(score, 1),
                })
        scored_parties.sort(key=lambda x: x["score"], reverse=True)
        suggested_parties = scored_parties[:3]

    best_party_id = (
        suggested_parties[0]["id"]
        if suggested_parties and suggested_parties[0]["score"] >= 55
        else None
    )

    # 2. Load ItemMaster catalog & best party's historical item rates (₹0 cost)
    catalog_items = db.query(models.ItemMaster).all()
    catalog_rates = {it.name: float(it.default_rate or 0) for it in catalog_items}

    party_history_rates = {}
    if best_party_id:
        hist_rows = (
            db.query(models.InvoiceItem.item_name, models.InvoiceItem.rate)
            .join(models.Invoice, models.Invoice.id == models.InvoiceItem.invoice_id)
            .filter(models.Invoice.party_id == best_party_id, models.Invoice.is_deleted == False)
            .order_by(models.Invoice.invoice_date.desc(), models.InvoiceItem.id.desc())
            .all()
        )
        for item_name, rate in hist_rows:
            if item_name and item_name not in party_history_rates and rate is not None:
                party_history_rates[item_name] = float(rate)

    all_item_names = list(dict.fromkeys(list(party_history_rates.keys()) + list(catalog_rates.keys())))

    # 3. Fuzzy match each extracted item & resolve rate
    enriched_items = []
    for row in raw_items:
        raw_name = (row.get("raw_item_name") or "").strip()
        meter = float(row.get("meter") or 0)
        slip_rate = float(row.get("rate") or 0)

        scored_items = []
        if raw_name and all_item_names:
            for cand in all_item_names:
                s = _fuzzy_score(raw_name, cand)
                if s >= 35:
                    scored_items.append({"name": cand, "score": round(s, 1)})
            scored_items.sort(key=lambda x: x["score"], reverse=True)

        top_suggestions = [x["name"] for x in scored_items[:3]]
        matched_name = scored_items[0]["name"] if scored_items and scored_items[0]["score"] >= 55 else raw_name

        if slip_rate > 0:
            final_rate = slip_rate
            rate_source = "challan"
        elif matched_name in party_history_rates:
            final_rate = party_history_rates[matched_name]
            rate_source = "party_history"
        elif matched_name in catalog_rates and catalog_rates[matched_name] > 0:
            final_rate = catalog_rates[matched_name]
            rate_source = "item_master"
        else:
            final_rate = 0.0
            rate_source = None

        enriched_items.append({
            "raw_item_name": raw_name,
            "suggested_item_name": matched_name,
            "item_suggestions": top_suggestions,
            "meter": meter,
            "rate": final_rate,
            "rate_source": rate_source,
        })

    return {
        "model_used": model,
        "raw_party_name": raw_party or None,
        "challan_number": parsed.get("challan_number"),
        "challan_date": parsed.get("challan_date"),
        "suggested_parties": suggested_parties,
        "items": enriched_items,
    }

