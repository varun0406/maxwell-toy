import { useState, useEffect } from 'react';
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';

import { useNavigate, useParams, useLocation, Navigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { partiesApi, paymentsApi, invoicesApi, analyticsApi, accountsApi } from '../../api/endpoints';
import { formatCurrency, formatDateShort } from '../../utils/format';
import { Plus, Phone, MapPin, Search, NotebookPen, FileText, CreditCard, X, Archive, ArrowLeft, ArrowUpDown, ChevronUp, ChevronDown, Edit2, Undo2, Trash2 } from 'lucide-react';
import { generateAndSharePartyStatement, openWhatsApp, generateAndShareLedger } from '../../utils/pdfGenerator';
import { SecureActionModal } from '../../components/SecureActionModal';
import CalculationEvidence from '../../components/CalculationEvidence';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';

const schema = z.object({
  name: z.string().min(1, 'Name required'),
  phone: z.string().optional(),
  email: z.string().email().optional().or(z.literal('')),
  agent_name: z.string().optional(),
  billing_address_line1: z.string().optional(),
  billing_address_line2: z.string().optional(),
  billing_address_line3: z.string().optional(),
  billing_city: z.string().optional(),
  shipping_address_line1: z.string().optional(),
  shipping_address_line2: z.string().optional(),
  shipping_address_line3: z.string().optional(),
  shipping_city: z.string().optional(),
  gstin: z.string().optional(),
  notes: z.string().optional(),
  area: z.string().optional(),
  reminder_date: z.string().optional(),
});
type PartyForm = z.infer<typeof schema>;

// ── Party List ──────────────────────────────────────────────────────────────
export function PartiesList() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const location = useLocation();
  const [showAdd, setShowAdd] = useState(location.state?.showAdd || false);
  const [secureActionId, setSecureActionId] = useState<number | null>(null);
  const [page, setPage] = useState(0);
  const PAGE_SIZE = 20;

  const [agent, setAgent] = useState('');
  const [sortParam, setSortParam] = useState('name_desc'); // Default as requested: A to Z desc order
  const debouncedSearch = useDebouncedValue(search, 400);
  
  // reset to first page when search changes
  useEffect(() => { setPage(0); }, [debouncedSearch, agent, sortParam]);

  const { data: agents = [] } = useQuery({
    queryKey: ['agents'],
    queryFn: () => analyticsApi.byAgent().then(r => r.data)
  });

  const { data, isLoading, refetch, isFetching } = useQuery({
    queryKey: ['parties', debouncedSearch, page, agent, sortParam],
    queryFn: () => partiesApi.list(debouncedSearch, page * PAGE_SIZE, PAGE_SIZE, false, agent || undefined, sortParam).then(r => r.data),
    placeholderData: keepPreviousData,
  });

  const parties = data?.items || [];
  const total = data?.total || 0;
  const totalPages = Math.ceil(total / PAGE_SIZE);

  return (
    <div className="page-content">
      <div className="page-header">
        <h1 className="page-title">Parties</h1>
        <p className="page-subtitle">{total} customers / suppliers</p>
      </div>

      <div className="search-bar" style={{ display: 'flex', gap: 8, background: 'none', padding: 0 }}>
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', background: 'var(--surface)', padding: '12px 16px', borderRadius: 16, border: '1px solid var(--border)' }}>
          <Search size={16} />
          <input
            placeholder="Search by name…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ border: 'none', background: 'transparent', flex: 1, outline: 'none', marginLeft: 8 }}
          />
          {search && <button onClick={() => setSearch('')} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}><X size={14} /></button>}
        </div>
        <select 
          value={sortParam} 
          onChange={e => setSortParam(e.target.value)}
          style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 16, padding: '0 12px', outline: 'none', cursor: 'pointer' }}
        >
          <option value="name_desc">Z-A</option>
          <option value="name">A-Z</option>
          <option value="dues">Dues</option>
        </select>
        <select 
          value={agent} 
          onChange={e => setAgent(e.target.value)}
          style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 16, padding: '0 12px', outline: 'none', cursor: 'pointer' }}
        >
          <option value="">All Agents</option>
          {agents.map((a: any) => (
            <option key={a.group_name} value={a.group_name}>{a.group_name}</option>
          ))}
        </select>
      </div>

      {isLoading && !isFetching ? (
        <div className="loading-screen"><div className="spinner" /></div>
      ) : parties.length === 0 ? (
        <div className="empty-state">
          <Search size={48} />
          <h3>{search ? 'No results' : 'No parties yet'}</h3>
          <p>{search ? 'Try a different name' : 'Add your first customer or supplier'}</p>
        </div>
      ) : (
        <div className="list-container">
          {parties.filter((p: any) => p && p.name).map((p: any) => (
            <div key={p.id} className="list-item" onClick={() => navigate(`/parties/${p.id}`)}>
              <div className="list-item-icon" style={{ background: 'var(--accent-glow)', color: 'var(--accent-dark)', fontWeight: 700, fontSize: 16 }}>
                {p.name.charAt(0).toUpperCase()}
              </div>
              <div className="list-item-body">
                <p className="list-item-title">{p.name}</p>
                <p className="list-item-sub">{p.phone || p.email || 'No contact info'}</p>
              </div>
              <div className="list-item-right" style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
                <CalculationEvidence
                  title={`${p.name} Outstanding`}
                  items={[
                    { label: 'Total Invoiced', value: p.total_invoiced || 0, operator: '+' },
                    { label: 'Journal Adjustments', value: p.total_journal || 0, operator: (p.total_journal || 0) >= 0 ? '+' : '-' },
                    { label: 'Total Paid', value: p.total_paid || 0, operator: '-' },
                    { label: 'Outstanding Due', value: p.outstanding || 0, operator: '=' }
                  ]}
                >
                  <span style={{ 
                    fontWeight: 700, fontSize: 14, 
                    color: (p.outstanding || 0) <= 0 ? 'var(--success)' : 
                           (p.overdue_days || 0) > 60 ? 'var(--danger)' : 
                           (p.overdue_days || 0) > 0 ? 'var(--warning)' : 'var(--text)'
                  }}>
                    {formatCurrency(p.outstanding || 0)}
                  </span>
                </CalculationEvidence>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', marginTop: 4, gap: 2 }}>
                  {p.busy_closing_balance !== undefined && p.busy_closing_balance !== null && (
                    <div style={{ fontSize: 11, display: 'flex', alignItems: 'center', gap: 4 }}>
                      <span style={{ color: 'var(--text-muted)' }}>BUSY: {formatCurrency(p.busy_closing_balance)}</span>
                      {Math.abs(Number(p.outstanding || 0) - Number(p.busy_closing_balance)) > 0.01 && (
                        <span style={{ color: 'var(--danger)', fontWeight: 600, background: 'rgba(239,68,68,0.1)', padding: '2px 6px', borderRadius: 4 }}>
                          Diff: {formatCurrency(Number(p.outstanding || 0) - Number(p.busy_closing_balance))}
                        </span>
                      )}
                    </div>
                  )}
                  {(p.bills_outstanding || 0) > 0 && <p style={{ fontSize: 10, color: 'var(--text-muted)' }}>Bills: {formatCurrency(p.bills_outstanding)}</p>}
                  {(p.unallocated_payments || 0) > 0 && <p style={{ fontSize: 10, color: 'var(--success)' }}>Adv: {formatCurrency(p.unallocated_payments)}</p>}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
                  {p.phone && (
                    <button 
                      className="btn-icon" 
                      style={{ padding: 4, background: 'rgba(37,211,102,0.1)', color: '#25d366' }}
                      onClick={(e) => {
                        e.stopPropagation();
                        openWhatsApp(p.phone, `Hi ${p.name}, this is a gentle reminder regarding your outstanding balance of ${formatCurrency(p.outstanding)}.`);
                      }}
                      title="WhatsApp Reminder"
                    >
                      <Phone size={12} />
                    </button>
                  )}
                  <button 
                    className="btn-icon" 
                    style={{ padding: 4, background: 'rgba(239,68,68,0.1)', color: 'var(--danger)' }}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSecureActionId(p.id);
                    }}
                  >
                    <Archive size={12} />
                  </button>
                </div>
              </div>
            </div>
          ))}
          {/* Pagination */}
          {totalPages > 1 && (
            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 12, padding: '20px 0' }}>
              <button className="btn btn-sm btn-secondary" disabled={page === 0} onClick={() => setPage(p => p - 1)}>← Prev</button>
              <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Page {page + 1} of {totalPages}</span>
              <button className="btn btn-sm btn-secondary" disabled={page >= totalPages - 1} onClick={() => setPage(p => p + 1)}>Next →</button>
            </div>
          )}
        </div>
      )}

      <button className="fab" onClick={() => setShowAdd(true)}>
        <Plus size={24} />
      </button>

      {showAdd && (
        <AddPartyModal onClose={() => setShowAdd(false)} onSuccess={() => { setShowAdd(false); refetch(); }} />
      )}

      <SecureActionModal
        isOpen={secureActionId !== null}
        onClose={() => setSecureActionId(null)}
        title="Archive Party"
        message="Enter Master PIN to hide this party. All related data will also be hidden."
        onConfirm={async () => {
          if (secureActionId) {
            await partiesApi.delete(secureActionId);
            qc.invalidateQueries();
          }
          setSecureActionId(null);
        }}
      />
    </div>
  );
}

// ── Party Detail ────────────────────────────────────────────────────────────
export function PartyDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [tab, setTab] = useState<'ledger' | 'invoices' | 'payments'>('ledger');
  const [showAllocateModal, setShowAllocateModal] = useState(false);
  const [showJournalModal, setShowJournalModal] = useState(false);
  const [editingJournal, setEditingJournal] = useState<any | null>(null);
  const [secureAction, setSecureAction] = useState<{ type: 'payment' | 'journal' | 'reverse_journal' | 'edit_journal', id: number } | null>(null);
  const [showEditModal, setShowEditModal] = useState(false);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [invFilter, setInvFilter] = useState<'all' | 'unpaid' | 'paid'>('unpaid');
  const [showStatementPreview, setShowStatementPreview] = useState(false);
  const [statementInvoices, setStatementInvoices] = useState<any[]>([]);
  const [invSort, setInvSort] = useState<{ col: 'date' | 'amount' | 'balance_due', dir: 'asc' | 'desc' }>({ col: 'date', dir: 'desc' });
  const qc = useQueryClient();

  if (id === 'new') {
    return <Navigate to="/parties" state={{ showAdd: true }} replace />;
  }

  const { data: party, refetch: refetchParty } = useQuery({
    queryKey: ['party', id],
    queryFn: () => partiesApi.get(Number(id)).then((r) => r.data),
  });
  
  const { data: ledger = [] } = useQuery({
    queryKey: ['ledger', id, fromDate, toDate],
    queryFn: () => partiesApi.ledger(Number(id), fromDate || undefined, toDate || undefined).then((r) => r.data),
    enabled: tab === 'ledger',
  });

  const { data: payments = [] } = useQuery({
    queryKey: ['payments', id],
    queryFn: () => paymentsApi.list(Number(id), undefined, 0, 1000).then(r => r.data.items)
  });

  const { data: unallocatedCredits = [] } = useQuery({
    queryKey: ['unallocated-credits', id],
    queryFn: () => partiesApi.unallocatedCredits(Number(id)).then(r => r.data),
    enabled: !!id,
  });

  const { data: invoicesTab = [] } = useQuery({
    queryKey: ['invoices-tab', id],
    queryFn: () => invoicesApi.list(Number(id), undefined, undefined, 0, 1000).then(r => r.data.items),
    enabled: tab === 'invoices',
  });
  
  const hasUnallocated = payments.some((p: any) => p.unallocated > 0) || unallocatedCredits.length > 0;
  const totalUnallocated =
    payments.reduce((sum: number, p: any) => sum + Number(p.unallocated), 0) +
    unallocatedCredits.reduce((sum: number, c: any) => sum + Number(c.unallocated), 0);

  const downloadPartyExport = async (kind: 'party' | 'bills' | 'payments') => {
    const requests = {
      party: analyticsApi.exportPartyBalances,
      bills: analyticsApi.exportBillBalances,
      payments: analyticsApi.exportPaymentLedger,
    };
    const response = await requests[kind](Number(id));
    const url = URL.createObjectURL(response.data);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${party.name.replace(/[^a-z0-9]+/gi, '_')}_${kind}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  if (!party) return <div className="loading-screen"><div className="spinner" /></div>;

  return (
    <div className="page-content">
      {/* Back button */}
      <div style={{ padding: '12px 20px 0' }}>
        <button
          onClick={() => navigate(-1)}
          style={{ display: 'flex', alignItems: 'center', gap: 6, background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: 13, fontWeight: 600, padding: '4px 0' }}
        >
          <ArrowLeft size={16} /> Back
        </button>
      </div>

      {/* Party Hero */}
      <div className="hero-card" style={{ marginTop: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div style={{ flex: 1 }}>
            <p className="hero-label">Net Outstanding</p>
            <div className="hero-amount">
              {formatCurrency(party?.outstanding || 0)}
            </div>
            
            <div style={{ display: 'flex', gap: 12, marginTop: 16 }}>
              <div style={{ background: 'rgba(0,0,0,0.2)', padding: '8px 12px', borderRadius: 8, flex: 1 }}>
                <p style={{ fontSize: 11, color: 'rgba(255,255,255,0.7)', marginBottom: 2 }}>Gross Due</p>
                <p style={{ fontSize: 14, fontWeight: 700, color: 'var(--danger-light, #ff8a8a)' }}>{formatCurrency(party?.bills_outstanding || 0)}</p>
              </div>
              <div style={{ background: 'rgba(0,0,0,0.2)', padding: '8px 12px', borderRadius: 8, flex: 1 }}>
                <p style={{ fontSize: 11, color: 'rgba(255,255,255,0.7)', marginBottom: 2 }}>Advance</p>
                <p style={{ fontSize: 14, fontWeight: 700, color: 'var(--success-light, #8affaa)' }}>{formatCurrency(party?.unallocated_payments || 0)}</p>
              </div>
            </div>
          </div>
          <div style={{
            width: 56, height: 56, borderRadius: 14,
            background: 'rgba(255,255,255,0.1)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: 24, fontWeight: 800,
          }}>
            {party?.name?.charAt(0)?.toUpperCase() || "?"}
          </div>
        </div>
        <p className="hero-sub" style={{ marginTop: 12, fontSize: 18, fontWeight: 700, color: '#fff' }}>{party.name}</p>
        <div style={{ display: 'flex', gap: 16, marginTop: 12, fontSize: 12, color: 'rgba(255,255,255,0.55)' }}>
          {party.phone && <span><Phone size={12} style={{ display: 'inline', marginRight: 4 }} />{party.phone}</span>}
          {party.billing_city && <span><MapPin size={12} style={{ display: 'inline', marginRight: 4 }} />{party.billing_city}</span>}
          {party.agent_name && <span>Agent: {party.agent_name}</span>}
          {party.area && <span style={{ background: 'rgba(255,255,255,0.2)', padding: '2px 6px', borderRadius: 4 }}>Area: {party.area}</span>}
        </div>
        <div style={{ marginTop: 12 }}>
          <button className="btn btn-sm" style={{ background: 'rgba(255,255,255,0.2)', color: 'white', border: 'none' }} onClick={() => setShowEditModal(true)}>
            Edit Party Details
          </button>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 16 }}>
          <div style={{ position: 'relative' }}>
            <select 
              className="btn btn-sm" 
              style={{ background: 'var(--accent)', color: 'white', border: 'none', appearance: 'none', paddingRight: 24 }}
              onChange={(e) => {
                if(e.target.value) {
                  downloadPartyExport(e.target.value as any);
                  e.target.value = "";
                }
              }}
            >
              <option value="" disabled selected>Export ▾</option>
              <option value="party">Export Balance Statement</option>
              <option value="bills">Export Bills</option>
              <option value="payments">Export Payments</option>
            </select>
            <ChevronDown size={14} style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', color: 'white', pointerEvents: 'none' }} />
          </div>
        </div>
      </div>
      
      {/* Calculation Evidence (Replaces the 6 noisy numbers) */}
      <div style={{ margin: '12px 20px', background: 'var(--surface)', borderRadius: 12, border: '1px solid var(--border)', padding: '12px 16px' }}>
        <p style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 8 }}>How is this calculated?</p>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 4 }}>
          <span>Total Invoiced</span><span>{formatCurrency(party.total_invoiced)}</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 4 }}>
          <span>Total Paid</span><span>-{formatCurrency(party.total_paid)}</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 4 }}>
          <span>Journal Adjustments</span><span>{party.total_journal >= 0 ? '+' : '-'}{formatCurrency(Math.abs(party.total_journal))}</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, fontWeight: 700, paddingTop: 4, borderTop: '1px solid var(--border)' }}>
          <span>Net Outstanding</span><span>{formatCurrency(party.outstanding)}</span>
        </div>
      </div>
      
      {hasUnallocated && (
          <div style={{ background: 'var(--accent-glow)', padding: '12px 16px', borderRadius: 12, margin: '16px 20px 0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                  <p style={{ fontSize: 12, color: 'var(--accent)', fontWeight: 600 }}>Advance / On Account</p>
                  <p style={{ fontSize: 16, fontWeight: 700, color: 'var(--accent)' }}>{formatCurrency(totalUnallocated)}</p>
              </div>
              <button className="btn btn-sm" style={{ background: 'var(--accent)', color: 'white' }} onClick={() => setShowAllocateModal(true)}>
                  Settle Bills
              </button>
          </div>
      )}

      {/* Quick actions */}
      <div className="quick-actions" style={{ marginTop: hasUnallocated ? 16 : 24 }}>
        <button className="quick-action-btn accent" onClick={() => navigate(`/invoices/new?party=${id}`)}>
          <FileText size={18} />New Invoice
        </button>
        <button className="quick-action-btn success" onClick={() => navigate(`/payments/new?party=${id}`)}>
          <CreditCard size={18} />Receipt
        </button>
        <button className="quick-action-btn" style={{ borderColor: 'var(--accent)', color: 'var(--accent)' }} onClick={() => setShowJournalModal(true)}>
          <NotebookPen size={18} />Journal / Adjustment
        </button>
        <button
          className="quick-action-btn warning"
          onClick={async () => {
            const unpaid = (await invoicesApi.list(Number(id), true, undefined, 0, 1000)).data.items;
            if (unpaid.length === 0) { alert('No pending invoices for this party.'); return; }
            setStatementInvoices(unpaid);
            setShowStatementPreview(true);
          }}
        >
          <FileText size={18} />Outstanding Statement
        </button>
        {party.phone && (
          <button
            className="quick-action-btn"
            style={{ borderColor: 'rgba(37,211,102,0.3)', color: '#25d366' }}
            onClick={() => openWhatsApp(party.phone, `Hi ${party.name}, please find the attached outstanding statement.`)}
          >
            <Phone size={18} />WhatsApp
          </button>
        )}
      </div>

      {/* Tabs */}
      <div className="chips">
        {(['ledger', 'invoices', 'payments'] as const).map((t) => (
          <button key={t} className={`chip ${tab === t ? 'active' : ''}`} onClick={() => setTab(t)}>
            {t.charAt(0).toUpperCase() + t.slice(1)}
          </button>
        ))}
      </div>

      {/* Ledger */}
      {tab === 'ledger' && (
        <div style={{ padding: '0 20px', marginTop: 8 }}>
          {/* Date Filters + Export */}
          <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap', alignItems: 'center' }}>
            <label style={{ fontSize: 12, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>From:</label>
            <input type="date" className="form-input" style={{ flex: 1, padding: '6px 12px', fontSize: 13 }} value={fromDate} onChange={e => setFromDate(e.target.value)} />
            <label style={{ fontSize: 12, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>To:</label>
            <input type="date" className="form-input" style={{ flex: 1, padding: '6px 12px', fontSize: 13 }} value={toDate} onChange={e => setToDate(e.target.value)} />
            {(fromDate || toDate) && (
              <button className="btn-icon" title="Clear dates" onClick={() => { setFromDate(''); setToDate(''); }}><X size={16} /></button>
            )}
            <button className="btn btn-sm" style={{ background: 'var(--accent)', color: 'white', whiteSpace: 'nowrap' }} onClick={() => generateAndShareLedger(party, ledger, fromDate, toDate)}>
              Export PDF
            </button>
          </div>

          {ledger.length === 0 ? (
            <div className="empty-state"><p>No transactions in this period</p></div>
          ) : (
            <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 'var(--radius-lg)', overflow: 'hidden' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr style={{ background: 'var(--bg-elevated)', borderBottom: '2px solid var(--border)' }}>
                    <th style={{ padding: '10px 14px', fontWeight: 700, color: 'var(--text-secondary)', textAlign: 'left', minWidth: 90 }}>Date</th>
                    <th style={{ padding: '10px 14px', fontWeight: 700, color: 'var(--text-secondary)', textAlign: 'left' }}>Bill / Ref No.</th>
                    <th style={{ padding: '10px 14px', fontWeight: 700, color: 'var(--text-secondary)', textAlign: 'right', minWidth: 110 }}>Debit (Dr)</th>
                    <th style={{ padding: '10px 14px', fontWeight: 700, color: 'var(--text-secondary)', textAlign: 'right', minWidth: 110 }}>Credit (Cr)</th>
                    <th style={{ padding: '10px 14px', fontWeight: 700, color: 'var(--text-secondary)', textAlign: 'right', minWidth: 110 }}>Balance</th>
                  </tr>
                </thead>
                <tbody>
                  {ledger.map((entry: any, i: number) => {
                    const amt = Number(entry.amount);
                    const isDebit = amt > 0;   // invoice / journal debit = party owes more
                    const isCr   = amt < 0;    // payment / credit note = party owes less
                    return (
                      <tr
                        key={i}
                        onClick={() => {
                          if (entry.type === 'invoice') navigate(`/invoices/new?view=${entry.record_id}`);
                          if (entry.type === 'payment') navigate(`/payments/${entry.record_id}`);
                        }}
                        style={{
                          cursor: entry.type === 'invoice' || entry.type === 'payment' ? 'pointer' : 'default',
                          borderBottom: '1px solid var(--border)',
                          transition: 'background 0.15s',
                        }}
                        onMouseEnter={e => (e.currentTarget.style.background = 'var(--bg-elevated)')}
                        onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                      >
                        <td style={{ padding: '9px 14px', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{formatDateShort(entry.date)}</td>
                        <td style={{ padding: '9px 14px' }}>
                          <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{entry.reference}</span>
                          <span style={{ marginLeft: 8, fontSize: 11, padding: '2px 6px', borderRadius: 4,
                            background: entry.type === 'invoice' ? 'rgba(99,102,241,0.12)' : entry.type === 'payment' ? 'rgba(34,197,94,0.12)' : 'rgba(234,179,8,0.12)',
                            color: entry.type === 'invoice' ? 'var(--accent)' : entry.type === 'payment' ? 'var(--success)' : 'var(--warning)'
                          }}>{entry.type === 'payment' ? 'receipt' : entry.type}</span>
                          {entry.description && !entry.description.startsWith('BUSY:') && (
                            <p style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>{entry.description}</p>
                          )}
                          {entry.type === 'journal' && entry.record_id && (
                            <div style={{ display: 'flex', gap: 6, marginTop: 4 }} onClick={(e) => e.stopPropagation()}>
                              <button
                                type="button"
                                className="action-pill-btn"
                                style={{ background: 'var(--bg-elevated)', color: 'var(--text-secondary)', padding: '2px 7px' }}
                                title="Edit Journal Entry"
                                onClick={() => setSecureAction({ type: 'edit_journal', id: entry.record_id })}
                              >
                                <Edit2 size={11} /> Edit
                              </button>
                              <button
                                type="button"
                                className="action-pill-btn"
                                style={{ background: 'rgba(245,158,11,0.12)', color: '#b45309', padding: '2px 7px' }}
                                title="Reverse Journal Entry"
                                onClick={() => setSecureAction({ type: 'reverse_journal', id: entry.record_id })}
                              >
                                <Undo2 size={11} /> Reverse
                              </button>
                              <button
                                type="button"
                                className="action-pill-btn"
                                style={{ background: 'rgba(239,68,68,0.1)', color: 'var(--danger)', padding: '2px 7px' }}
                                title="Hide Journal Entry"
                                onClick={() => setSecureAction({ type: 'journal', id: entry.record_id })}
                              >
                                <Trash2 size={11} />
                              </button>
                            </div>
                          )}
                        </td>
                        <td style={{ padding: '9px 14px', textAlign: 'right', fontWeight: 600, color: isDebit ? 'var(--text-primary)' : 'transparent' }}>
                          {isDebit ? formatCurrency(Math.abs(amt)) : '—'}
                        </td>
                        <td style={{ padding: '9px 14px', textAlign: 'right', fontWeight: 600, color: isCr ? 'var(--success)' : 'transparent' }}>
                          {isCr ? formatCurrency(Math.abs(amt)) : '—'}
                        </td>
                        <td style={{ padding: '9px 14px', textAlign: 'right', fontWeight: 700, color: Number(entry.running_balance) > 0 ? 'var(--warning)' : 'var(--success)' }}>
                          {formatCurrency(Number(entry.running_balance))}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr style={{ background: 'var(--bg-elevated)', borderTop: '2px solid var(--border)' }}>
                    <td colSpan={2} style={{ padding: '10px 14px', fontWeight: 700, fontSize: 12, color: 'var(--text-secondary)' }}>CLOSING BALANCE</td>
                    <td colSpan={2} />
                    <td style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 800, fontSize: 14, color: 'var(--warning)' }}>
                      {formatCurrency(ledger[ledger.length - 1]?.running_balance || 0)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Invoices */}
      {tab === 'invoices' && (
        <div style={{ padding: '0 20px', marginTop: 8 }}>
          {/* Filter + Sort toolbar */}
          <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap', alignItems: 'center' }}>
            <div className="chips" style={{ margin: 0 }}>
              {(['all', 'unpaid', 'paid'] as const).map(f => (
                <button key={f} className={`chip ${invFilter === f ? 'active' : ''}`} onClick={() => setInvFilter(f)} style={{ fontSize: 12, padding: '4px 10px' }}>
                  {f.charAt(0).toUpperCase() + f.slice(1)}
                </button>
              ))}
            </div>
            <div style={{ flex: 1 }} />
            <button
              style={{ display: 'flex', alignItems: 'center', gap: 4, background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 8, padding: '4px 10px', fontSize: 12, cursor: 'pointer', color: 'var(--text-secondary)' }}
              onClick={() => setInvSort(s => s.col === 'date' ? { col: 'date', dir: s.dir === 'asc' ? 'desc' : 'asc' } : { col: 'date', dir: 'desc' })}
            >
              Date {invSort.col === 'date' ? (invSort.dir === 'asc' ? <ChevronUp size={12} /> : <ChevronDown size={12} />) : <ArrowUpDown size={12} />}
            </button>
            <button
              style={{ display: 'flex', alignItems: 'center', gap: 4, background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 8, padding: '4px 10px', fontSize: 12, cursor: 'pointer', color: 'var(--text-secondary)' }}
              onClick={() => setInvSort(s => s.col === 'amount' ? { col: 'amount', dir: s.dir === 'asc' ? 'desc' : 'asc' } : { col: 'amount', dir: 'desc' })}
            >
              Amount {invSort.col === 'amount' ? (invSort.dir === 'asc' ? <ChevronUp size={12} /> : <ChevronDown size={12} />) : <ArrowUpDown size={12} />}
            </button>
            <button
              style={{ display: 'flex', alignItems: 'center', gap: 4, background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 8, padding: '4px 10px', fontSize: 12, cursor: 'pointer', color: 'var(--text-secondary)' }}
              onClick={() => setInvSort(s => s.col === 'balance_due' ? { col: 'balance_due', dir: s.dir === 'asc' ? 'desc' : 'asc' } : { col: 'balance_due', dir: 'desc' })}
            >
              Balance {invSort.col === 'balance_due' ? (invSort.dir === 'asc' ? <ChevronUp size={12} /> : <ChevronDown size={12} />) : <ArrowUpDown size={12} />}
            </button>
          </div>

          {(() => {
            let rows = [...invoicesTab];
            if (invFilter === 'unpaid') rows = rows.filter((i: any) => !i.is_paid);
            if (invFilter === 'paid') rows = rows.filter((i: any) => i.is_paid);
            rows.sort((a: any, b: any) => {
              const col = invSort.col;
              const va = col === 'date' ? new Date(a.invoice_date).getTime() : Number(a[col]);
              const vb = col === 'date' ? new Date(b.invoice_date).getTime() : Number(b[col]);
              return invSort.dir === 'asc' ? va - vb : vb - va;
            });

            if (rows.length === 0) return <div className="empty-state"><p>No invoices match this filter</p></div>;

            const totalAmt = rows.reduce((s: number, i: any) => s + Number(i.amount), 0);
            const totalDue = rows.reduce((s: number, i: any) => s + Number(i.balance_due), 0);

            return (
              <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 'var(--radius-lg)', overflow: 'hidden' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead>
                    <tr style={{ background: 'var(--bg-elevated)', borderBottom: '2px solid var(--border)' }}>
                      <th style={{ padding: '10px 14px', fontWeight: 700, color: 'var(--text-secondary)', textAlign: 'left' }}>Date</th>
                      <th style={{ padding: '10px 14px', fontWeight: 700, color: 'var(--text-secondary)', textAlign: 'left' }}>Invoice No.</th>
                      <th style={{ padding: '10px 14px', fontWeight: 700, color: 'var(--text-secondary)', textAlign: 'right' }}>Amount</th>
                      <th style={{ padding: '10px 14px', fontWeight: 700, color: 'var(--text-secondary)', textAlign: 'right' }}>Balance Due</th>
                      <th style={{ padding: '10px 14px', fontWeight: 700, color: 'var(--text-secondary)', textAlign: 'center' }}>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((inv: any) => (
                      <tr
                        key={inv.id}
                        onClick={() => navigate(`/invoices/new?view=${inv.id}`)}
                        style={{ cursor: 'pointer', borderBottom: '1px solid var(--border)', transition: 'background 0.15s' }}
                        onMouseEnter={e => (e.currentTarget.style.background = 'var(--bg-elevated)')}
                        onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                      >
                        <td style={{ padding: '9px 14px', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{formatDateShort(inv.invoice_date)}</td>
                        <td style={{ padding: '9px 14px', fontWeight: 600 }}>{inv.invoice_number}</td>
                        <td style={{ padding: '9px 14px', textAlign: 'right', fontWeight: 600 }}>{formatCurrency(inv.amount)}</td>
                        <td style={{ padding: '9px 14px', textAlign: 'right', fontWeight: 700, color: Number(inv.balance_due) > 0 ? 'var(--warning)' : 'var(--success)' }}>
                          {Number(inv.balance_due) > 0 ? formatCurrency(inv.balance_due) : '—'}
                        </td>
                        <td style={{ padding: '9px 14px', textAlign: 'center' }}>
                          <span style={{
                            fontSize: 11, fontWeight: 700, padding: '3px 8px', borderRadius: 6,
                            background: inv.is_paid ? 'rgba(34,197,94,0.12)' : 'rgba(234,179,8,0.12)',
                            color: inv.is_paid ? 'var(--success)' : 'var(--warning)'
                          }}>
                            {inv.is_paid ? 'PAID' : 'UNPAID'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr style={{ background: 'var(--bg-elevated)', borderTop: '2px solid var(--border)' }}>
                      <td colSpan={2} style={{ padding: '10px 14px', fontWeight: 700, fontSize: 12, color: 'var(--text-secondary)' }}>TOTAL ({rows.length} bills)</td>
                      <td style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 800 }}>{formatCurrency(totalAmt)}</td>
                      <td style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 800, color: 'var(--warning)' }}>{formatCurrency(totalDue)}</td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            );
          })()}
        </div>
      )}

      {/* Payments */}
      {tab === 'payments' && (
        <div style={{ padding: '0 20px', marginTop: 8 }}>
          {payments.length === 0 ? (
            <div className="empty-state"><p>No payments recorded</p></div>
          ) : (
            payments.map((pmt: any) => (
              <div
                key={pmt.id}
                className="ledger-row"
                style={{ cursor: 'pointer' }}
                onClick={() => navigate(`/payments/${pmt.id}`)}
              >
                <div className="ledger-dot payment" />
                <div style={{ flex: 1 }}>
                  <p style={{ fontSize: 14, fontWeight: 600 }}>PMT-{String(pmt.id).padStart(4, '0')}</p>
                  <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>{formatDateShort(pmt.payment_date)}</p>
                </div>
                <div style={{ textAlign: 'right', display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
                  <p style={{ fontSize: 14, fontWeight: 700, color: 'var(--success)' }}>{formatCurrency(pmt.amount)}</p>
                  {(pmt.discount_amount || 0) > 0 && <span className="badge" style={{ marginTop: 4, fontSize: 10, background: 'rgba(234,179,8,0.15)', color: 'var(--warning)' }}>Disc: {formatCurrency(pmt.discount_amount)}</span>}
                  <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>{pmt.mode?.toUpperCase() || 'CASH'}</p>
                </div>
              </div>
            ))
          )}
        </div>
      )}
      
      {showAllocateModal && (
          <AllocateOnAccountModal 
            partyId={Number(id)} 
            onClose={() => setShowAllocateModal(false)} 
            payments={payments.filter((p: any) => p.unallocated > 0)}
            credits={unallocatedCredits}
          />
      )}

      {(showJournalModal || editingJournal) && (
        <JournalModal
          partyId={Number(id)}
          editingJournal={editingJournal}
          onClose={() => { setShowJournalModal(false); setEditingJournal(null); }}
          onSuccess={() => { setShowJournalModal(false); setEditingJournal(null); qc.invalidateQueries(); }}
        />
      )}

      <SecureActionModal
        isOpen={secureAction !== null}
        onClose={() => setSecureAction(null)}
        title={
          secureAction?.type === 'payment'
            ? 'Hide Payment'
            : secureAction?.type === 'edit_journal'
              ? 'Edit Journal Entry'
              : secureAction?.type === 'reverse_journal'
                ? 'Reverse Journal Entry'
                : 'Hide Journal Entry'
        }
        message={
          secureAction?.type === 'edit_journal'
            ? 'Enter Master PIN to edit this journal entry.'
            : secureAction?.type === 'reverse_journal'
              ? 'Enter Master PIN to create an offsetting reversal entry and restore any linked bill balance.'
              : `Enter Master PIN to hide this ${secureAction?.type === 'payment' ? 'payment' : 'journal entry'}. Balances will be recalibrated.`
        }
        onConfirm={async () => {
          if (secureAction?.type === 'payment') {
            await paymentsApi.delete(secureAction.id);
          } else if (secureAction?.type === 'journal') {
            await partiesApi.deleteJournalEntry(secureAction.id);
          } else if (secureAction?.type === 'reverse_journal') {
            await partiesApi.reverseJournalEntry(secureAction.id);
          } else if (secureAction?.type === 'edit_journal') {
            const jnlRes = await partiesApi.getJournalEntry(secureAction.id);
            setEditingJournal(jnlRes.data);
            setSecureAction(null);
            return;
          }
          qc.invalidateQueries();
          setSecureAction(null);
        }}
      />

      {showEditModal && (
        <EditPartyModal 
          party={party} 
          onClose={() => setShowEditModal(false)} 
          onSuccess={() => { setShowEditModal(false); refetchParty(); qc.invalidateQueries({ queryKey: ['parties'] }); }} 
        />
      )}

      {/* Outstanding Statement Preview Modal */}
      {showStatementPreview && (
        <StatementPreviewModal
          party={party}
          invoices={statementInvoices}
          unallocated={totalUnallocated}
          journalBalance={Number(party.total_journal || 0)}
          hasUnallocated={hasUnallocated}
          onSettleBills={() => {
            setShowStatementPreview(false);
            setShowAllocateModal(true);
          }}
          onClose={() => setShowStatementPreview(false)}
          onDownload={() => {
            generateAndSharePartyStatement(party, statementInvoices, totalUnallocated, Number(party.total_journal || 0));
          }}
        />
      )}
    </div>
  );
}


// ── Statement Preview Modal ─────────────────────────────────────────────────
function StatementPreviewModal({
  party,
  invoices,
  unallocated,
  journalBalance,
  hasUnallocated,
  onSettleBills,
  onClose,
  onDownload,
}: {
  party: any;
  invoices: any[];
  unallocated: number;
  journalBalance: number;
  hasUnallocated?: boolean;
  onSettleBills?: () => void;
  onClose: () => void;
  onDownload: () => void;
}) {
  const today = new Date().toLocaleDateString('en-IN');
  // Sort old-to-new by invoice_date, then id
  const sortedInvoices = [...invoices].sort(
    (a: any, b: any) =>
      new Date(a.invoice_date).getTime() - new Date(b.invoice_date).getTime() || Number(a.id) - Number(b.id)
  );
  const totalBillAmt = sortedInvoices.reduce((s: number, i: any) => s + Number(i.amount || 0), 0);
  const totalRecvdAmt = sortedInvoices.reduce((s: number, i: any) => s + Math.max(0, Number(i.amount || 0) - Number(i.balance_due || 0)), 0);
  const totalBills = sortedInvoices.reduce((s: number, i: any) => s + Number(i.balance_due || 0), 0);
  const netPayable = totalBills - unallocated + journalBalance;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-sheet"
        style={{ maxWidth: 620, maxHeight: '90vh', overflowY: 'auto' }}
        onClick={e => e.stopPropagation()}
      >
        <div className="modal-handle" />
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
          <div>
            <h2 className="modal-title" style={{ marginBottom: 2 }}>Outstanding Statement</h2>
            <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>{today} · Oldest to Newest</p>
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: 4 }}>✕</button>
        </div>

        {/* Party info */}
        <div style={{ background: 'var(--bg-elevated)', borderRadius: 12, padding: '12px 16px', marginBottom: 16 }}>
          <p style={{ fontWeight: 700, fontSize: 15 }}>{party.name}</p>
          {party.phone && <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>📞 {party.phone}</p>}
          {party.agent_name && <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>Agent: {party.agent_name}</p>}
          {party.billing_city && <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>📍 {party.billing_city}</p>}
        </div>

        {/* Invoice table */}
        <div style={{ overflowX: 'auto', marginBottom: 16 }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
            <thead>
              <tr style={{ background: 'var(--bg-elevated)', borderBottom: '2px solid var(--border)' }}>
                <th style={{ padding: '8px 8px', textAlign: 'left', fontWeight: 700, color: 'var(--text-secondary)' }}>Invoice No.</th>
                <th style={{ padding: '8px 8px', textAlign: 'left', fontWeight: 700, color: 'var(--text-secondary)' }}>Date</th>
                <th style={{ padding: '8px 8px', textAlign: 'right', fontWeight: 700, color: 'var(--text-secondary)' }}>Bill Amt</th>
                <th style={{ padding: '8px 8px', textAlign: 'right', fontWeight: 700, color: 'var(--text-secondary)' }}>Recvd Amt</th>
                <th style={{ padding: '8px 8px', textAlign: 'right', fontWeight: 700, color: 'var(--text-secondary)' }}>Pending Amt</th>
              </tr>
            </thead>
            <tbody>
              {sortedInvoices.map((inv: any, i: number) => {
                const billAmt = Number(inv.amount || 0);
                const pendingAmt = Number(inv.balance_due || 0);
                const recvdAmt = Math.max(0, billAmt - pendingAmt);
                return (
                  <tr key={inv.id} style={{ borderBottom: '1px solid var(--border)', background: i % 2 === 0 ? 'transparent' : 'var(--bg-elevated)' }}>
                    <td style={{ padding: '8px 8px', fontWeight: 600 }}>{inv.invoice_number}</td>
                    <td style={{ padding: '8px 8px', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{formatDateShort(inv.invoice_date)}</td>
                    <td style={{ padding: '8px 8px', textAlign: 'right' }}>{formatCurrency(billAmt)}</td>
                    <td style={{ padding: '8px 8px', textAlign: 'right', color: recvdAmt > 0 ? 'var(--success)' : 'var(--text-muted)' }}>{formatCurrency(recvdAmt)}</td>
                    <td style={{ padding: '8px 8px', textAlign: 'right', fontWeight: 700, color: 'var(--warning)' }}>{formatCurrency(pendingAmt)}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr style={{ borderTop: '2px solid var(--border)', background: 'var(--bg-elevated)', fontWeight: 700 }}>
                <td colSpan={2} style={{ padding: '8px 8px' }}>Total ({sortedInvoices.length} bills)</td>
                <td style={{ padding: '8px 8px', textAlign: 'right' }}>{formatCurrency(totalBillAmt)}</td>
                <td style={{ padding: '8px 8px', textAlign: 'right', color: 'var(--success)' }}>{formatCurrency(totalRecvdAmt)}</td>
                <td style={{ padding: '8px 8px', textAlign: 'right', color: 'var(--warning)' }}>{formatCurrency(totalBills)}</td>
              </tr>
            </tfoot>
          </table>
        </div>

        {/* Totals */}
        <div style={{ background: 'var(--bg-elevated)', borderRadius: 12, padding: '12px 16px', marginBottom: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, fontSize: 13 }}>
            <span style={{ color: 'var(--text-secondary)' }}>Total Pending Bills</span>
            <span style={{ fontWeight: 600 }}>{formatCurrency(totalBills)}</span>
          </div>
          {unallocated > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, fontSize: 13 }}>
              <span style={{ color: 'var(--success)' }}>Advance / On Account (−)</span>
              <span style={{ fontWeight: 600, color: 'var(--success)' }}>−{formatCurrency(unallocated)}</span>
            </div>
          )}
          {journalBalance !== 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, fontSize: 13 }}>
              <span style={{ color: 'var(--text-secondary)' }}>Journal Adjustment</span>
              <span style={{ fontWeight: 600 }}>{formatCurrency(journalBalance)}</span>
            </div>
          )}
          <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10, display: 'flex', justifyContent: 'space-between', fontSize: 15 }}>
            <span style={{ fontWeight: 700 }}>Net Payable</span>
            <span style={{ fontWeight: 800, color: netPayable > 0 ? 'var(--warning)' : 'var(--success)' }}>{formatCurrency(netPayable)}</span>
          </div>
        </div>

        {/* Actions */}
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button className="btn btn-secondary" style={{ flex: 1 }} onClick={onClose}>Close</button>
          {hasUnallocated && onSettleBills && (
            <button
              className="btn"
              style={{ flex: 1, background: 'rgba(16, 185, 129, 0.14)', color: 'var(--success)', border: '1px solid rgba(16, 185, 129, 0.35)', fontWeight: 700 }}
              onClick={onSettleBills}
            >
              ✓ Settle Bills
            </button>
          )}
          <button
            className="btn btn-primary"
            style={{ flex: 1 }}
            onClick={() => { onDownload(); onClose(); }}
          >
            📄 Download PDF
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Allocate On-Account Modal ───────────────────────────────────────────────
function AllocateOnAccountModal({ partyId, payments, credits = [], onClose }: { partyId: number, payments: any[], credits?: any[], onClose: () => void }) {
    const qc = useQueryClient();
    const sources = [
      ...payments.map((p: any) => ({
        key: `payment:${p.id}`,
        kind: 'payment' as const,
        id: p.id,
        unallocated: Number(p.unallocated),
        label: `PMT-${String(p.id).padStart(4, '0')} — Avail: ${formatCurrency(p.unallocated)}`,
      })),
      ...credits.map((c: any) => {
        const desc = (c.description || 'Credit Note / Sale Return').split(' | ').pop();
        return {
          key: `journal:${c.id}`,
          kind: 'journal' as const,
          id: c.id,
          unallocated: Number(c.unallocated),
          label: `CR-${String(c.id).padStart(4, '0')} (${desc}) — Avail: ${formatCurrency(c.unallocated)}`,
        };
      }),
    ];

    const [selectedKey, setSelectedKey] = useState<string>(sources[0]?.key || '');
    const [allocations, setAllocations] = useState<{ [invoiceId: number]: number }>({});
    const [draftAllocations, setDraftAllocations] = useState<{ [invoiceId: number]: string }>({});
    const [loading, setLoading] = useState(false);
    const [err, setErr] = useState('');
    
    const { data: unpaidInvoices = [] } = useQuery({
      queryKey: ['unpaid_invoices', partyId],
      queryFn: () => invoicesApi.list(partyId, true, undefined, 0, 1000).then(r => r.data.items.sort((a: any, b: any) => new Date(a.invoice_date).getTime() - new Date(b.invoice_date).getTime())),
    });
    
    const selectedSource = sources.find(s => s.key === selectedKey);
    const availableAmount = selectedSource ? selectedSource.unallocated : 0;
    const totalAllocated = Object.values(allocations).reduce((sum, val) => sum + (val || 0), 0);
    const remainingToAllocate = availableAmount - totalAllocated;
    
    const handleAllocationChange = (invoiceId: number, value: string, maxLimit: number) => {
      let numValue = Number(value);
      if (numValue < 0) numValue = 0;
      if (numValue > maxLimit) numValue = maxLimit;
      setAllocations(prev => ({ ...prev, [invoiceId]: numValue }));
    };
    
    const onSubmit = async () => {
        if (loading) return;
        if (!selectedSource) return;
        if (remainingToAllocate < 0) {
            setErr("Allocations exceed available balance.");
            return;
        }
        
        setLoading(true); setErr('');
        try {
            // Commit any pending drafts before submitting
            const finalAllocations = { ...allocations };
            Object.entries(draftAllocations).forEach(([invIdStr, val]) => {
                const invId = Number(invIdStr);
                if (val !== '') {
                    const inv = unpaidInvoices.find(i => i.id === invId);
                    if (inv) {
                        let num = Number(val);
                        if (num < 0) num = 0;
                        if (num > Number(inv.balance_due)) num = Number(inv.balance_due);
                        finalAllocations[invId] = num;
                    }
                }
            });

            const payload = Object.entries(finalAllocations)
              .filter(([_, amount]) => amount > 0)
              .map(([invoice_id, amount]) => ({
                  invoice_id: Number(invoice_id),
                  allocated_amount: amount
              }));
              
            if (selectedSource.kind === 'payment') {
              await paymentsApi.allocate(selectedSource.id, payload);
            } else {
              await partiesApi.allocateJournal(selectedSource.id, payload);
            }
            qc.invalidateQueries();
            onClose();
        } catch (e: any) {
            setErr(e.response?.data?.detail || 'Failed to allocate balance');
        } finally {
            setLoading(false);
        }
    };
    
    return (
        <div className="modal-overlay" onClick={onClose}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()} style={{ height: '80vh', display: 'flex', flexDirection: 'column' }}>
            <div className="modal-handle" />
            <h2 className="modal-title">Settle Bills (On Account)</h2>
            {err && <div style={{ color: 'var(--danger)', fontSize: 13, marginBottom: 12 }}>{err}</div>}
            
            <div style={{ flex: 1, overflowY: 'auto', paddingRight: 8, paddingBottom: 16 }}>
                <div className="form-group">
                    <label className="form-label">Select Payment or Credit / Sale Return</label>
                    <select 
                        className="form-select" 
                        value={selectedKey} 
                        onChange={(e) => { setSelectedKey(e.target.value); setAllocations({}); setDraftAllocations({}); }}
                    >
                        {sources.map(s => (
                            <option key={s.key} value={s.key}>
                                {s.label}
                            </option>
                        ))}
                    </select>
                </div>
                
                {selectedSource && (
                    <div style={{ background: 'var(--bg-elevated)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)', padding: 14, marginBottom: 20 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                        <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>
                            Select Bills to Settle
                        </p>
                        <div style={{ fontSize: 12, textAlign: 'right' }}>
                            <p style={{ color: 'var(--text-secondary)' }}>Remaining to Allocate:</p>
                            <p style={{ color: remainingToAllocate < 0 ? 'var(--danger)' : 'var(--success)', fontWeight: 700, fontSize: 14 }}>
                                {formatCurrency(remainingToAllocate)}
                            </p>
                        </div>
                      </div>
        
                      {unpaidInvoices.length === 0 ? (
                          <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>No pending bills for this party.</p>
                      ) : (
                          unpaidInvoices.map((inv: any) => (
                            <div key={inv.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 0', borderBottom: '1px solid var(--border)', fontSize: 13 }}>
                                <div>
                                    <span style={{ color: 'var(--text)', fontWeight: 500, display: 'block' }}>{inv.invoice_number}</span>
                                    <span style={{ color: 'var(--text-secondary)', fontSize: 12 }}>Due: {formatCurrency(inv.balance_due)}</span>
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                    <input 
                                        type="number" 
                                        className="form-input" 
                                        style={{ width: 100, padding: '6px 10px', fontSize: 13 }}
                                        placeholder="0.00"
                                        value={draftAllocations[inv.id] !== undefined ? draftAllocations[inv.id] : (allocations[inv.id] || '')}
                                        onChange={(e) => setDraftAllocations(prev => ({ ...prev, [inv.id]: e.target.value }))}
                                    />
                                    <button 
                                        type="button" 
                                        className="btn btn-sm" 
                                        style={{ background: allocations[inv.id] === Number(draftAllocations[inv.id]) || (draftAllocations[inv.id] === undefined && allocations[inv.id] > 0) ? 'var(--success)' : 'var(--accent)', color: 'white', padding: '4px 12px' }}
                                        onClick={() => {
                                            const val = draftAllocations[inv.id];
                                            if (val !== undefined) {
                                                handleAllocationChange(inv.id, val, Number(inv.balance_due));
                                                setDraftAllocations(prev => { const next = {...prev}; delete next[inv.id]; return next; });
                                            }
                                        }}
                                    >
                                        OK
                                    </button>
                                </div>
                            </div>
                          ))
                      )}
                    </div>
                )}
            </div>
            
            <div style={{ display: 'flex', gap: 10, marginTop: 16, paddingTop: 16, borderTop: '1px solid var(--border)' }}>
                <button type="button" className="btn btn-secondary" style={{ flex: 1 }} onClick={onClose}>Cancel</button>
                <button type="button" className="btn btn-primary" style={{ flex: 1 }} disabled={loading || totalAllocated <= 0 || remainingToAllocate < 0} onClick={onSubmit}>
                  {loading ? 'Processing…' : 'Apply Balance'}
                </button>
            </div>
          </div>
        </div>
    )
}

// ── Add Party Modal ─────────────────────────────────────────────────────────
function AddPartyModal({ onClose, onSuccess }: { onClose: () => void; onSuccess: () => void }) {
  const { register, handleSubmit, formState: { errors } } = useForm<PartyForm>({ resolver: zodResolver(schema) });
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  const onSubmit = async (data: PartyForm) => {
    if (loading) return;
    setLoading(true);
    try {
      const payload = { ...data };
      if (payload.reminder_date) {
        payload.reminder_date = new Date(payload.reminder_date).toISOString();
      } else {
        payload.reminder_date = undefined;
      }
      
      await partiesApi.create(payload);
      onSuccess();
    } catch (e: any) {
      setErr(e.response?.data?.detail || 'Failed to create party');
    } finally { setLoading(false); }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-sheet" style={{ maxWidth: 800 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-handle" />
        <h2 className="modal-title">New Party</h2>
        {err && <div style={{ color: 'var(--danger)', fontSize: 13, marginBottom: 12 }}>{err}</div>}
        <form onSubmit={handleSubmit(onSubmit)}>
          <div className="party-form-grid">
            <div>
              <h4 style={{ margin: '8px 0', fontSize: 14, color: 'var(--accent-glow)' }}>General</h4>
              <div className="form-group">
                <label className="form-label">Name *</label>
                <input className="form-input" placeholder="Party / Company name" {...register('name')} />
                {errors.name && <span className="form-error">{errors.name.message}</span>}
              </div>
              <div className="form-group">
                <label className="form-label">Agent Name</label>
                <input className="form-input" placeholder="e.g. Rahul Agent" {...register('agent_name')} />
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <div className="form-group" style={{ flex: 1 }}>
                  <label className="form-label">Phone</label>
                  <input className="form-input" type="tel" placeholder="+91 9999999999" {...register('phone')} />
                </div>
                <div className="form-group" style={{ flex: 1 }}>
                  <label className="form-label">Email</label>
                  <input className="form-input" type="email" placeholder="party@email.com" {...register('email')} />
                </div>
              </div>
              <div className="form-group">
                <label className="form-label">PINCODE</label>
                <input className="form-input" placeholder="380001" {...register('gstin')} />
              </div>

              <h4 style={{ margin: '16px 0 8px', fontSize: 14, color: 'var(--accent-glow)' }}>Categorization & Reminders</h4>
              <div style={{ display: 'flex', gap: 8 }}>
                <div className="form-group" style={{ flex: 1 }}>
                  <label className="form-label">Area</label>
                  <input className="form-input" placeholder="e.g. North Zone" {...register('area')} />
                </div>
                <div className="form-group" style={{ flex: 1 }}>
                  <label className="form-label">Reminder Date</label>
                  <input className="form-input" type="date" {...register('reminder_date')} />
                </div>
              </div>
            </div>

            <div>
              <h4 style={{ margin: '8px 0', fontSize: 14, color: 'var(--accent-glow)' }}>Billing Address</h4>
              <div className="form-group">
                <input className="form-input" placeholder="Line 1" {...register('billing_address_line1')} />
              </div>
              <div className="form-group">
                <input className="form-input" placeholder="Line 2" {...register('billing_address_line2')} />
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <div className="form-group" style={{ flex: 1 }}>
                  <input className="form-input" placeholder="Line 3" {...register('billing_address_line3')} />
                </div>
                <div className="form-group" style={{ flex: 1 }}>
                  <input className="form-input" placeholder="City" {...register('billing_city')} />
                </div>
              </div>

              <h4 style={{ margin: '16px 0 8px', fontSize: 14, color: 'var(--accent-glow)' }}>Shipping Address</h4>
              <div className="form-group">
                <input className="form-input" placeholder="Line 1" {...register('shipping_address_line1')} />
              </div>
              <div className="form-group">
                <input className="form-input" placeholder="Line 2" {...register('shipping_address_line2')} />
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <div className="form-group" style={{ flex: 1 }}>
                  <input className="form-input" placeholder="Line 3" {...register('shipping_address_line3')} />
                </div>
                <div className="form-group" style={{ flex: 1 }}>
                  <input className="form-input" placeholder="City" {...register('shipping_city')} />
                </div>
              </div>
            </div>
          </div>
          
          <div style={{ display: 'flex', gap: 10, marginTop: 8 }}>
            <button type="button" className="btn btn-secondary" style={{ flex: 1 }} onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" style={{ flex: 1 }} disabled={loading}>
              {loading ? 'Saving…' : 'Add Party'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── Edit Party Modal ────────────────────────────────────────────────────────
function EditPartyModal({ party, onClose, onSuccess }: { party: any; onClose: () => void; onSuccess: () => void }) {
  const { register, handleSubmit, formState: { errors } } = useForm<PartyForm>({ 
    resolver: zodResolver(schema),
    defaultValues: {
      ...party,
      reminder_date: party.reminder_date ? party.reminder_date.split('T')[0] : '',
    }
  });
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  const onSubmit = async (data: PartyForm) => {
    if (loading) return;
    setLoading(true);
    try {
      // If reminder date is set, convert it to iso string or keep it as YYYY-MM-DD
      const payload = { ...data };
      if (payload.reminder_date) {
        payload.reminder_date = new Date(payload.reminder_date).toISOString();
      } else {
        payload.reminder_date = undefined;
      }
      
      await partiesApi.update(party.id, payload);
      onSuccess();
    } catch (e: any) {
      setErr(e.response?.data?.detail || 'Failed to update party');
    } finally { setLoading(false); }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-sheet" style={{ maxWidth: 800 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-handle" />
        <h2 className="modal-title">Edit Party</h2>
        {err && <div style={{ color: 'var(--danger)', fontSize: 13, marginBottom: 12 }}>{err}</div>}
        <form onSubmit={handleSubmit(onSubmit)}>
          <div style={{ maxHeight: '70vh', overflowY: 'auto', paddingRight: 8, paddingBottom: 16, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24 }}>
            <div>
              <h4 style={{ margin: '8px 0', fontSize: 14, color: 'var(--accent-glow)' }}>General</h4>
              <div className="form-group">
                <label className="form-label">Name *</label>
                <input className="form-input" placeholder="Party / Company name" {...register('name')} />
                {errors.name && <span className="form-error">{errors.name.message}</span>}
              </div>
              <div className="form-group">
                <label className="form-label">Agent Name</label>
                <input className="form-input" placeholder="e.g. Rahul Agent" {...register('agent_name')} />
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <div className="form-group" style={{ flex: 1 }}>
                  <label className="form-label">Phone</label>
                  <input className="form-input" type="tel" placeholder="+91 9999999999" {...register('phone')} />
                </div>
                <div className="form-group" style={{ flex: 1 }}>
                  <label className="form-label">Email</label>
                  <input className="form-input" type="email" placeholder="party@email.com" {...register('email')} />
                </div>
              </div>
              <div className="form-group">
                <label className="form-label">PINCODE</label>
                <input className="form-input" placeholder="380001" {...register('gstin')} />
              </div>

              <h4 style={{ margin: '16px 0 8px', fontSize: 14, color: 'var(--accent-glow)' }}>Categorization & Reminders</h4>
              <div style={{ display: 'flex', gap: 8 }}>
                <div className="form-group" style={{ flex: 1 }}>
                  <label className="form-label">Area</label>
                  <input className="form-input" placeholder="e.g. North Zone" {...register('area')} />
                </div>
                <div className="form-group" style={{ flex: 1 }}>
                  <label className="form-label">Reminder Date</label>
                  <input className="form-input" type="date" {...register('reminder_date')} />
                </div>
              </div>
            </div>

            <div>
              <h4 style={{ margin: '8px 0', fontSize: 14, color: 'var(--accent-glow)' }}>Billing Address</h4>
              <div className="form-group">
                <input className="form-input" placeholder="Line 1" {...register('billing_address_line1')} />
              </div>
              <div className="form-group">
                <input className="form-input" placeholder="Line 2" {...register('billing_address_line2')} />
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <div className="form-group" style={{ flex: 1 }}>
                  <input className="form-input" placeholder="Line 3" {...register('billing_address_line3')} />
                </div>
                <div className="form-group" style={{ flex: 1 }}>
                  <input className="form-input" placeholder="City" {...register('billing_city')} />
                </div>
              </div>

              <h4 style={{ margin: '16px 0 8px', fontSize: 14, color: 'var(--accent-glow)' }}>Shipping Address</h4>
              <div className="form-group">
                <input className="form-input" placeholder="Line 1" {...register('shipping_address_line1')} />
              </div>
              <div className="form-group">
                <input className="form-input" placeholder="Line 2" {...register('shipping_address_line2')} />
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <div className="form-group" style={{ flex: 1 }}>
                  <input className="form-input" placeholder="Line 3" {...register('shipping_address_line3')} />
                </div>
                <div className="form-group" style={{ flex: 1 }}>
                  <input className="form-input" placeholder="City" {...register('shipping_city')} />
                </div>
              </div>
            </div>
          </div>
          
          <div style={{ display: 'flex', gap: 10, marginTop: 8 }}>
            <button type="button" className="btn btn-secondary" style={{ flex: 1 }} onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" style={{ flex: 1 }} disabled={loading}>
              {loading ? 'Saving…' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── Journal Entry Modal ──────────────────────────────────────────────────────────
function JournalModal({ partyId, editingJournal, onClose, onSuccess }: { partyId: number; editingJournal?: any; onClose: () => void; onSuccess: () => void }) {
  const { data: accounts } = useQuery({ queryKey: ['accounts'], queryFn: () => accountsApi.list(), select: r => r.data });
  const { data: partyInvoices = [] } = useQuery({
    queryKey: ['party-invoices-for-journal', partyId],
    queryFn: () => invoicesApi.list(partyId, false, undefined, 0, 500).then(r => r.data.items),
  });

  const [form, setForm] = useState({
    amount: editingJournal ? String(Math.abs(Number(editingJournal.amount))) : '',
    entry_date: editingJournal?.entry_date
      ? String(editingJournal.entry_date).split('T')[0]
      : new Date().toISOString().split('T')[0],
    description: editingJournal?.description || '',
    type: editingJournal && Number(editingJournal.amount) < 0 ? 'discount' : 'charge',
    account_id: editingJournal?.account_id ? String(editingJournal.account_id) : '',
    invoice_id: editingJournal?.invoice_id ? String(editingJournal.invoice_id) : '',
  });
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  const availableInvoices = form.type === 'discount'
    ? partyInvoices.filter((inv: any) => Number(inv.balance_due) > 0 || inv.id === editingJournal?.invoice_id)
    : partyInvoices;

  const selectedInvoice = partyInvoices.find((inv: any) => inv.id === Number(form.invoice_id));

  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => 
    setForm(f => ({ ...f, [k]: e.target.value }));

  const onSubmit = async () => {
    if (loading) return;
    if (!form.amount || Number(form.amount) <= 0) { setErr('Amount must be > 0'); return; }
    if (form.type === 'discount' && selectedInvoice && !editingJournal && Number(form.amount) > Number(selectedInvoice.balance_due)) {
      setErr(`Discount cannot exceed selected bill balance due (${formatCurrency(selectedInvoice.balance_due)})`);
      return;
    }
    setLoading(true); setErr('');
    try {
      const finalAmount = form.type === 'charge' ? Number(form.amount) : -Number(form.amount);
      if (editingJournal) {
        await partiesApi.updateJournalEntry(editingJournal.id, {
          amount: finalAmount,
          entry_date: new Date(form.entry_date).toISOString(),
          account_id: form.account_id ? Number(form.account_id) : null,
          invoice_id: form.invoice_id ? Number(form.invoice_id) : null,
          description: form.description,
        });
      } else {
        await partiesApi.addJournalEntry(partyId, {
          amount: finalAmount,
          entry_date: new Date(form.entry_date).toISOString(),
          account_id: form.account_id ? Number(form.account_id) : undefined,
          invoice_id: form.invoice_id ? Number(form.invoice_id) : undefined,
          description: form.description
        });
      }
      onSuccess();
    } catch (e: any) {
      setErr(e?.response?.data?.detail || 'Failed to save journal entry');
    } finally { setLoading(false); }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-sheet" onClick={e => e.stopPropagation()}>
        <div className="modal-handle" />
        <h2 className="modal-title">{editingJournal ? 'Edit Journal Entry' : 'General Account Adjustment'}</h2>
        <p style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 16 }}>Use this to round-off balances, apply discounts, or charge penalties.</p>
        
        {err && <div style={{ color: 'var(--danger)', fontSize: 13, marginBottom: 12 }}>{err}</div>}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label">Type *</label>
            <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
              <button 
                className="btn" 
                style={{ flex: 1, padding: '10px 0', border: form.type === 'charge' ? '2px solid var(--warning)' : '1px solid var(--border)', background: form.type === 'charge' ? 'rgba(251,191,36,0.1)' : 'transparent', color: form.type === 'charge' ? 'var(--warning)' : 'var(--text-muted)' }}
                onClick={() => setForm({ ...form, type: 'charge', invoice_id: '' })}
              >
                Charge (+)
              </button>
              <button 
                className="btn" 
                style={{ flex: 1, padding: '10px 0', border: form.type === 'discount' ? '2px solid var(--success)' : '1px solid var(--border)', background: form.type === 'discount' ? 'rgba(34,211,165,0.1)' : 'transparent', color: form.type === 'discount' ? 'var(--success)' : 'var(--text-muted)' }}
                onClick={() => setForm({ ...form, type: 'discount', invoice_id: '' })}
              >
                Discount (-)
              </button>
            </div>
            <p style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 6 }}>
              {form.type === 'charge' ? 'Increases the party\'s due amount.' : 'Decreases the party\'s due amount.'}
            </p>
          </div>

          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label">
              Link to Bill / Invoice (Optional)
            </label>
            <select className="form-select" value={form.invoice_id} onChange={set('invoice_id')}>
              <option value="">-- General / On Account (No specific bill) --</option>
              {availableInvoices.map((inv: any) => (
                <option key={inv.id} value={inv.id}>
                  {inv.invoice_number} · {formatDateShort(inv.invoice_date)} · Due: {formatCurrency(inv.balance_due)} (Total: {formatCurrency(inv.amount)})
                </option>
              ))}
            </select>
            <p style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
              {form.invoice_id
                ? (form.type === 'discount'
                    ? 'Will reduce the selected bill\'s Balance Due directly.'
                    : 'Will increase the selected bill\'s Balance Due directly.')
                : 'Applies to party ledger without changing a specific bill.'}
            </p>
          </div>

          <div style={{ display: 'flex', gap: 12 }}>
            <div className="form-group" style={{ flex: 1, marginBottom: 0 }}>
              <label className="form-label">Amount *</label>
              <input className="form-input" type="number" step="0.01" placeholder="0.00" value={form.amount} onChange={set('amount')} />
            </div>
            <div className="form-group" style={{ flex: 1, marginBottom: 0 }}>
              <label className="form-label">Date *</label>
              <input className="form-input" type="date" value={form.entry_date} onChange={set('entry_date')} />
            </div>
          </div>
          
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label">Master Account (Optional)</label>
            <select className="form-select" value={form.account_id} onChange={set('account_id')}>
              <option value="">-- None --</option>
              {accounts?.map((a: any) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
          </div>
          
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label">Description</label>
            <input className="form-input" placeholder="e.g. Round off difference" value={form.description} onChange={set('description')} />
          </div>
        </div>

        <div style={{ display: 'flex', gap: 10, marginTop: 20 }}>
          <button type="button" className="btn btn-secondary" style={{ flex: 1 }} onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn-primary" style={{ flex: 1 }} disabled={loading} onClick={onSubmit}>
            {loading ? 'Saving…' : 'Add Entry'}
          </button>
        </div>
      </div>
    </div>
  );
}
