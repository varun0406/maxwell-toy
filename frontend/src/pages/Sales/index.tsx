import { useState, useEffect } from 'react';
import { useForm, useFieldArray } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { invoicesApi, partiesApi, addressBookApi, challansApi } from '../../api/endpoints';
import { formatCurrency, formatDate } from '../../utils/format';
import { Share as ShareIcon, Plus, ChevronLeft, X, Search, MapPin, Edit2, Trash2, Image as ImageIcon, Copy, CreditCard, Filter, FileText, Undo2, Camera, Sparkles } from 'lucide-react';
import { generateAndShareInvoice } from '../../utils/pdfGenerator';
import { SecureActionModal } from '../../components/SecureActionModal';
import { SearchCombobox } from '../../components/SearchCombobox';
import type { ComboboxOption } from '../../components/SearchCombobox';
import { ItemAutocomplete } from '../../components/ItemAutocomplete';
import { AddressFormModal } from '../AddressBook';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { ImageViewerModal } from '../../components/ImageViewerModal';
import { compressImageIfNeeded } from '../../utils/imageCompressor';

const itemSchema = z.object({
  item_name: z.string().min(1, 'Required'),
  meter: z.coerce.number().min(0.01, 'Required'),
  rate: z.coerce.number().min(0.01, 'Required'),
});

const schema = z.object({
  party_id: z.coerce.number().min(1, 'Select a party'),
  invoice_number: z.string().optional(),
  description: z.string().optional(),
  invoice_date: z.string().min(1, 'Date required'),
  due_days: z.coerce.number().min(0, 'Must be >= 0').optional(),
  billing_address: z.string().optional(),
  shipping_address: z.string().optional(),
  delivery_challan_url: z.string().optional(),
  items: z.array(itemSchema).min(1, 'At least one item required'),
});
type InvoiceForm = z.infer<typeof schema>;

// Helpers
function getPaymentStatus(inv: any): 'paid' | 'partial' | 'unpaid' {
  if (inv.is_paid) return 'paid';
  if (Number(inv.balance_due) < Number(inv.amount)) return 'partial';
  return 'unpaid';
}

function getDateRange(filter: string): { from: string; to: string } | null {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const fmt = (d: Date) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  if (filter === 'today') { const t = fmt(now); return { from: t, to: t }; }
  if (filter === 'week') { const s = new Date(now); s.setDate(now.getDate() - now.getDay()); return { from: fmt(s), to: fmt(now) }; }
  if (filter === 'month') { const s = new Date(now.getFullYear(), now.getMonth(), 1); return { from: fmt(s), to: fmt(now) }; }
  return null;
}

// Invoice List
export function InvoicesList() {
  const navigate = useNavigate();
  const [filter, setFilter] = useState<'all' | 'unpaid'>('all');
  const [search, setSearch] = useState('');
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | 'week' | 'month' | 'custom'>('all');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [showAmountFilter, setShowAmountFilter] = useState(false);
  const [minAmount, setMinAmount] = useState('');
  const [maxAmount, setMaxAmount] = useState('');
  const [page, setPage] = useState(0);
  const [challanModalUrl, setChallanModalUrl] = useState<string | null>(null);
  const PAGE_SIZE = 20;

  const debouncedSearch = useDebouncedValue(search, 400);
  const debouncedMinAmount = useDebouncedValue(minAmount, 400);
  const debouncedMaxAmount = useDebouncedValue(maxAmount, 400);

  // Reset to page 0 when any filter changes
  useEffect(() => { setPage(0); }, [filter, debouncedSearch, dateFilter, customFrom, customTo, debouncedMinAmount, debouncedMaxAmount]);

  const dateRange = dateFilter === 'custom'
    ? (customFrom || customTo ? { from: customFrom, to: customTo } : null)
    : getDateRange(dateFilter);

  const { data, isLoading, isFetching } = useQuery({
    queryKey: ['invoices', filter, debouncedSearch, dateFilter, customFrom, customTo, debouncedMinAmount, debouncedMaxAmount, page],
    queryFn: () =>
      invoicesApi.list(
        undefined, filter === 'unpaid', debouncedSearch, page * PAGE_SIZE, PAGE_SIZE,
        dateRange?.from || undefined,
        dateRange?.to ? dateRange.to + 'T23:59:59' : undefined,
        debouncedMinAmount ? parseFloat(debouncedMinAmount) : undefined,
        debouncedMaxAmount ? parseFloat(debouncedMaxAmount) : undefined,
      ).then(r => r.data),
    placeholderData: keepPreviousData,
  });

  const invoices = data?.items || [];
  const totalCount = data?.total || 0;
  const summaryTotal = data?.summary_total || 0;
  const totalPages = Math.ceil(totalCount / PAGE_SIZE);
  const qc = useQueryClient();
  const [secureAction, setSecureAction] = useState<{ type: 'edit' | 'delete', id: number } | null>(null);

  const DATE_CHIPS = [
    { id: 'all' as const, label: 'All Time' },
    { id: 'today' as const, label: 'Today' },
    { id: 'week' as const, label: 'This Week' },
    { id: 'month' as const, label: 'This Month' },
    { id: 'custom' as const, label: 'Custom' },
  ];

  return (
    <div className="page-content">
      <div className="page-header">
        <h1 className="page-title">Invoices</h1>
        <p className="page-subtitle">{totalCount} records · {formatCurrency(summaryTotal)}</p>
      </div>

      <div className="search-bar">
        <Search size={16} />
        <input placeholder="Search invoice # or party…" value={search} onChange={e => setSearch(e.target.value)} />
        {search && <button onClick={() => setSearch('')} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}><X size={14} /></button>}
        <button onClick={() => setShowAmountFilter(s => !s)} style={{ background: 'none', border: 'none', color: showAmountFilter ? 'var(--accent)' : 'var(--text-muted)', cursor: 'pointer', padding: '0 4px' }} title="Filter by amount">
          <Filter size={14} />
        </button>
      </div>

      {showAmountFilter && (
        <div style={{ display: 'flex', gap: 8, padding: '0 20px', marginBottom: 8 }}>
          <input className="form-input" type="number" placeholder="Min ₹" value={minAmount} onChange={e => setMinAmount(e.target.value)} style={{ flex: 1, padding: '8px 10px', fontSize: 13 }} />
          <input className="form-input" type="number" placeholder="Max ₹" value={maxAmount} onChange={e => setMaxAmount(e.target.value)} style={{ flex: 1, padding: '8px 10px', fontSize: 13 }} />
          {(minAmount || maxAmount) && <button onClick={() => { setMinAmount(''); setMaxAmount(''); }} style={{ background: 'none', border: 'none', color: 'var(--danger)', cursor: 'pointer' }}><X size={14} /></button>}
        </div>
      )}

      <div className="chips">
        <button className={`chip ${filter === 'all' ? 'active' : ''}`} onClick={() => setFilter('all')}>All</button>
        <button className={`chip ${filter === 'unpaid' ? 'active' : ''}`} onClick={() => setFilter('unpaid')}>Unpaid</button>
      </div>

      {/* F4: Date filter chips */}
      <div style={{ display: 'flex', gap: 6, overflowX: 'auto', padding: '0 20px 12px', scrollbarWidth: 'none' }}>
        {DATE_CHIPS.map(chip => (
          <button key={chip.id} onClick={() => setDateFilter(chip.id)} style={{ flexShrink: 0, padding: '5px 12px', borderRadius: 20, border: `1px solid ${dateFilter === chip.id ? 'var(--accent)' : 'var(--border)'}`, background: dateFilter === chip.id ? 'var(--accent-glow)' : 'transparent', color: dateFilter === chip.id ? 'var(--accent)' : 'var(--text-muted)', fontSize: 12, fontWeight: dateFilter === chip.id ? 600 : 400, cursor: 'pointer', whiteSpace: 'nowrap' }}>
            {chip.label}
          </button>
        ))}
      </div>

      {dateFilter === 'custom' && (
        <div style={{ display: 'flex', gap: 8, padding: '0 20px', marginBottom: 12 }}>
          <input className="form-input" type="date" value={customFrom} onChange={e => setCustomFrom(e.target.value)} style={{ flex: 1, padding: '8px 10px', fontSize: 13 }} />
          <input className="form-input" type="date" value={customTo} onChange={e => setCustomTo(e.target.value)} style={{ flex: 1, padding: '8px 10px', fontSize: 13 }} />
        </div>
      )}

      {isLoading && !isFetching ? (
        <div className="loading-screen"><div className="spinner" /></div>
      ) : invoices.length === 0 ? (
        <div className="empty-state">
          <Plus size={48} />
          <h3>{search ? 'No matches' : 'No invoices yet'}</h3>
          <p>{search ? 'Try a different search' : 'Create your first invoice to get started'}</p>
        </div>
      ) : (
        <div className="list-container">
          {invoices.map((inv: any) => {
            const status = getPaymentStatus(inv);
            const pct = Number(inv.amount) > 0 ? Math.round((1 - Number(inv.balance_due) / Number(inv.amount)) * 100) : 100;
            const partyName = inv.party_name || inv.party?.name || (inv.party_id ? `Customer #${inv.party_id}` : 'Customer');
            const initial = (partyName.trim()[0] || 'C').toUpperCase();
            return (
              <div 
                key={inv.id} 
                className="invoice-big-card" 
                onClick={() => navigate(`/invoices/new?view=${inv.id}`)}
              >
                {/* Top Row: Full-width Party Name Header */}
                <div className="card-party-header">
                  <div className="party-avatar-badge">
                    {initial}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <h3 
                      className="card-party-name" 
                      onClick={(e) => { e.stopPropagation(); navigate(`/parties/${inv.party_id}`); }}
                      title="View Party Details"
                    >
                      {partyName}
                    </h3>
                    <div className="card-inv-meta">
                      <span className="card-inv-number">{inv.invoice_number}</span>
                      <span className="meta-dot">·</span>
                      <span>{formatDate(inv.invoice_date)}</span>
                      {inv.due_date && (
                        <>
                          <span className="meta-dot">·</span>
                          <span style={{ color: status !== 'paid' ? '#b45309' : 'inherit' }}>
                            Due {formatDate(inv.due_date)}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {/* Middle Financial Summary Box */}
                <div className="card-financial-box">
                  <div>
                    <p className="financial-label">{status === 'paid' ? 'Total Paid' : 'Balance Due'}</p>
                    <p 
                      className="financial-value" 
                      style={{ color: status === 'paid' ? 'var(--success)' : status === 'partial' ? '#d97706' : 'var(--danger)' }}
                    >
                      {formatCurrency(status === 'paid' ? inv.amount : inv.balance_due)}
                    </p>
                    {status !== 'paid' && (
                      <p className="financial-sub">
                        Bill Total: {formatCurrency(inv.amount)}
                        {status === 'partial' && (
                          <span style={{ color: 'var(--success)', marginLeft: 6 }}>
                            · Paid: {formatCurrency(Number(inv.amount) - Number(inv.balance_due))}
                          </span>
                        )}
                      </p>
                    )}
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
                    <span className={`status-pill ${status}`}>
                      {status === 'paid' ? '✓ PAID' : status === 'partial' ? `⏳ PARTIAL (${pct}%)` : '⚠️ UNPAID'}
                    </span>
                    {inv.delivery_challan_url && (
                      <button
                        type="button"
                        className="challan-badge-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          setChallanModalUrl(inv.delivery_challan_url);
                        }}
                      >
                        <ImageIcon size={13} />
                        <span>Challan</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Partial Payment Progress Bar */}
                {status === 'partial' && (
                  <div className="card-progress-bar">
                    <div style={{ width: `${pct}%` }} />
                  </div>
                )}

                {/* Dedicated Action Toolbar */}
                <div className="card-actions-bar" onClick={(e) => e.stopPropagation()}>
                  <button 
                    type="button"
                    className="card-action-btn pdf" 
                    title="Share Invoice with Delivery Challan"
                    onClick={async () => { 
                      const party = (await partiesApi.get(inv.party_id)).data; 
                      const fullInv = (await invoicesApi.get(inv.id)).data; 
                      generateAndShareInvoice(fullInv, party); 
                    }}
                  >
                    <ShareIcon size={14} />
                    <span>Share PDF</span>
                  </button>

                  <button 
                    type="button"
                    className="card-action-btn" 
                    title="Duplicate invoice" 
                    onClick={() => navigate(`/invoices/new?duplicate=${inv.id}`)}
                  >
                    <Copy size={14} />
                    <span>Duplicate</span>
                  </button>

                  {status !== 'paid' && (
                    <button 
                      type="button"
                      className="card-action-btn pay" 
                      title="Receive payment" 
                      onClick={() => navigate(`/payments/new?party=${inv.party_id}&invoice=${inv.id}&amount=${inv.balance_due}`)}
                    >
                      <CreditCard size={14} />
                      <span>Receive Pay</span>
                    </button>
                  )}

                  <button 
                    type="button"
                    className="card-action-btn" 
                    title="Sales Return / Credit Note" 
                    onClick={() => navigate(`/vouchers/sales-return?party_id=${inv.party_id}&invoice_id=${inv.id}`)}
                  >
                    <Undo2 size={14} />
                    <span>Return</span>
                  </button>

                  <button 
                    type="button"
                    className="card-action-btn" 
                    title="Edit invoice"
                    onClick={() => setSecureAction({ type: 'edit', id: inv.id })}
                  >
                    <Edit2 size={14} />
                    <span>Edit</span>
                  </button>

                  <button 
                    type="button"
                    className="card-action-btn danger" 
                    title="Delete invoice"
                    onClick={() => setSecureAction({ type: 'delete', id: inv.id })}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            );
          })}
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

      <button className="fab" onClick={() => navigate('/invoices/new')}><Plus size={24} /></button>

      <SecureActionModal
        isOpen={secureAction !== null}
        onClose={() => setSecureAction(null)}
        title={secureAction?.type === 'edit' ? 'Edit Invoice' : 'Hide Invoice'}
        message={secureAction?.type === 'edit' ? 'Enter Master PIN to edit this invoice.' : 'Enter Master PIN to hide this invoice. Balances will be recalibrated.'}
        onConfirm={async () => {
          if (secureAction?.type === 'edit') navigate(`/invoices/new?edit=${secureAction.id}`);
          else if (secureAction?.type === 'delete') { await invoicesApi.delete(secureAction.id); qc.invalidateQueries(); }
          setSecureAction(null);
        }}
      />

      <ImageViewerModal
        isOpen={!!challanModalUrl}
        onClose={() => setChallanModalUrl(null)}
        imageUrl={challanModalUrl}
        title="Delivery Challan"
      />
    </div>
  );
}

// New Invoice Form
export function NewInvoice() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const qc = useQueryClient();
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [suggestedNumber, setSuggestedNumber] = useState('');
  const [showAddressPicker, setShowAddressPicker] = useState<'billing' | 'shipping' | null>(null);
  const [addressSearch, setAddressSearch] = useState('');
  const [showNewAddressForm, setShowNewAddressForm] = useState(false);
  const [uploadingChallan, setUploadingChallan] = useState(false);
  const [scanningChallan, setScanningChallan] = useState(false);
  const [scanResult, setScanResult] = useState<any | null>(null);
  const [viewChallanModalUrl, setViewChallanModalUrl] = useState<string | null>(null);

  const applyScanResult = (data: any) => {
    setScanResult(data);
    // Auto-select top party if none selected yet and confidence >= 70
    if (!watch('party_id') && data?.suggested_parties?.length > 0 && data.suggested_parties[0].score >= 70) {
      const topParty = data.suggested_parties[0];
      setValue('party_id', Number(topParty.id));
      const fullParty = parties.find((p: any) => p.id === Number(topParty.id));
      if (fullParty) {
        setValue('billing_address', [fullParty.billing_address_line1, fullParty.billing_address_line2, fullParty.billing_address_line3, fullParty.billing_city].filter(Boolean).join(', '));
        setValue('shipping_address', [fullParty.shipping_address_line1, fullParty.shipping_address_line2, fullParty.shipping_address_line3, fullParty.shipping_city].filter(Boolean).join(', '));
      }
    }
    // Auto-fill items if form only has the initial blank row
    const curItems = watch('items') || [];
    const isBlank = curItems.length === 1 && !curItems[0]?.item_name && !curItems[0]?.meter;
    if (isBlank && Array.isArray(data?.items) && data.items.length > 0) {
      setValue('items', data.items.map((it: any) => ({
        item_name: it.suggested_item_name || it.raw_item_name || '',
        meter: Number(it.meter) || 0,
        rate: Number(it.rate) || 0,
      })));
    }
  };

  const handleScanChallan = async (opts: { file?: File; imageUrl?: string; hd?: boolean }) => {
    setScanningChallan(true);
    try {
      let fileToScan = opts.file;
      if (fileToScan) {
        fileToScan = await compressImageIfNeeded(fileToScan);
        // Also upload & attach to invoice if not already attached
        if (!watch('delivery_challan_url')) {
          setUploadingChallan(true);
          try {
            const up = await invoicesApi.upload(fileToScan);
            setValue('delivery_challan_url', up.data.url);
          } finally {
            setUploadingChallan(false);
          }
        }
      }
      const res = await challansApi.scan({ file: fileToScan, imageUrl: opts.imageUrl, hd: opts.hd });
      applyScanResult(res.data);
    } catch (err: any) {
      const msg = err?.response?.data?.detail || err?.message || 'AI scan failed';
      alert(`Challan AI Scan failed: ${msg}`);
    } finally {
      setScanningChallan(false);
    }
  };

  const handleChallanUpload = async (file: File) => {
    setUploadingChallan(true);
    try {
      const fileToUpload = await compressImageIfNeeded(file);
      const res = await invoicesApi.upload(fileToUpload);
      setValue('delivery_challan_url', res.data.url);
    } catch (err: any) {
      const msg = err?.response?.data?.detail || err?.message || 'Upload failed';
      alert(`Upload failed: ${msg}`);
    } finally {
      setUploadingChallan(false);
    }
  };

  const editId = searchParams.get('edit') ? Number(searchParams.get('edit')) : null;
  const duplicateId = searchParams.get('duplicate') ? Number(searchParams.get('duplicate')) : null;
  const viewId = searchParams.get('view') ? Number(searchParams.get('view')) : null;
  const targetId = editId || duplicateId || viewId;

  const { data: targetInvoice } = useQuery({ queryKey: ['invoice', targetId], queryFn: () => invoicesApi.get(targetId!).then(r => r.data), enabled: !!targetId });

  const [pendingSubmitData, setPendingSubmitData] = useState<InvoiceForm | null>(null);
  const [showSummaryModal, setShowSummaryModal] = useState(false);

  const [partySearch, setPartySearch] = useState('');
  const { data: parties = [] } = useQuery({ queryKey: ['parties', partySearch], queryFn: () => partiesApi.list(partySearch, 0, 100).then(r => r.data.items) });
  const { data: addressEntries = [] } = useQuery({ queryKey: ['address-book', addressSearch], queryFn: () => addressBookApi.list(addressSearch || undefined).then(r => r.data), enabled: showAddressPicker !== null });

  const today = new Date().toISOString().split('T')[0];
  const { register, control, handleSubmit, watch, formState: { errors }, setValue } = useForm<InvoiceForm>({
    resolver: zodResolver(schema),
    defaultValues: { party_id: searchParams.get('party') ? Number(searchParams.get('party')) : undefined, invoice_date: today, items: [{ item_name: '', meter: 0, rate: 0 }], due_days: 0 },
  });

  useEffect(() => {
    if (targetInvoice) {
      setValue('party_id', targetInvoice.party_id);
      
      if (!duplicateId) {
        setValue('invoice_number', targetInvoice.invoice_number);
        setValue('invoice_date', targetInvoice.invoice_date.split('T')[0]);
        if (targetInvoice.due_date) { const diff = new Date(targetInvoice.due_date).getTime() - new Date(targetInvoice.invoice_date).getTime(); setValue('due_days', Math.max(0, Math.ceil(diff / 86400000))); }
        else setValue('due_days', 0);
        if (targetInvoice.delivery_challan_url) setValue('delivery_challan_url', targetInvoice.delivery_challan_url);
      } else {
        setValue('invoice_date', today);
        setValue('due_days', 0);
      }

      setValue('description', targetInvoice.description || '');
      setValue('billing_address', targetInvoice.billing_address || '');
      setValue('shipping_address', targetInvoice.shipping_address || '');
      if (targetInvoice.items?.length > 0) setValue('items', targetInvoice.items.map((i: any) => ({ item_name: i.item_name, meter: i.meter, rate: i.rate })));
    }
  }, [targetInvoice, duplicateId, setValue, today]);

  useEffect(() => {
    const challanUrl = searchParams.get('challan_url');
    if (challanUrl && !targetId) {
      setValue('delivery_challan_url', decodeURIComponent(challanUrl));
    }
    const partyParam = searchParams.get('party');
    if (partyParam && !targetId && parties.length > 0) {
      const pid = Number(partyParam);
      setValue('party_id', pid);
      const party = parties.find((p: any) => p.id === pid);
      if (party) {
        setValue('billing_address', [party.billing_address_line1, party.billing_address_line2, party.billing_address_line3, party.billing_city].filter(Boolean).join(', '));
        setValue('shipping_address', [party.shipping_address_line1, party.shipping_address_line2, party.shipping_address_line3, party.shipping_city].filter(Boolean).join(', '));
      }
    }
  }, [searchParams, targetId, setValue, parties]);

  const { fields, append, remove } = useFieldArray({ control, name: 'items' });
  const watchItems = watch('items');
  const watchPartyId = watch('party_id');
  const totalAmount = watchItems?.reduce((s, i) => s + ((i.meter || 0) * (i.rate || 0)), 0) || 0;

  const partyOptions: ComboboxOption[] = (Array.isArray(parties) ? parties : []).map((p: any) => ({ value: p.id, label: p.name, sublabel: p.phone || p.billing_city || '' }));

  const handlePartySelect = (opt: ComboboxOption) => {
    setValue('party_id', Number(opt.value));
    const party = parties.find((p: any) => p.id === opt.value);
    if (party) {
      setValue('billing_address', [party.billing_address_line1, party.billing_address_line2, party.billing_address_line3, party.billing_city].filter(Boolean).join(', '));
      setValue('shipping_address', [party.shipping_address_line1, party.shipping_address_line2, party.shipping_address_line3, party.shipping_city].filter(Boolean).join(', '));
    }
  };

  const handleAddressSelect = (entry: any, type: 'billing' | 'shipping') => {
    setValue(type === 'billing' ? 'billing_address' : 'shipping_address', [entry.address_line1, entry.address_line2, entry.city].filter(Boolean).join(', '));
    setShowAddressPicker(null); setAddressSearch('');
  };

  const onSubmit = (data: InvoiceForm) => {
    if (viewId) return;
    setPendingSubmitData(data);
    setShowSummaryModal(true);
  };

  const confirmSubmit = async () => {
    if (loading || !pendingSubmitData) return;
    const data = pendingSubmitData;
    setLoading(true); setErr(''); setSuggestedNumber('');
    try {
      let computedDueDate: string | undefined;
      if (data.due_days && data.due_days > 0) { const d = new Date(data.invoice_date); d.setDate(d.getDate() + data.due_days); computedDueDate = d.toISOString(); }
      const payload = { ...data, invoice_date: new Date(data.invoice_date).toISOString(), due_date: computedDueDate };
      if (editId) await invoicesApi.update(editId, payload);
      else await invoicesApi.create(payload);
      qc.invalidateQueries();
      setShowSummaryModal(false);
      navigate(-1);
    } catch (e: any) {
      const detail = e.response?.data?.detail || 'Failed to save invoice';
      setErr(detail);
      setShowSummaryModal(false);
      // F7: Parse suggested next number from conflict error
      const invMatch = detail.match(/INV[\/\-][^\s'"]+/);
      if (invMatch) {
        const parts = invMatch[0].split(/[\/\-]/);
        const num = parseInt(parts[parts.length - 1], 10);
        if (!isNaN(num)) {
          const sep = invMatch[0].includes('/') ? '/' : '-';
          const suggested = parts.slice(0, -1).join(sep) + sep + String(num + 1).padStart(parts[parts.length - 1].length, '0');
          setSuggestedNumber(suggested);
        }
      }
    } finally { setLoading(false); }
  };

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', background: 'var(--bg-base)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '20px 20px 16px', borderBottom: '1px solid var(--border)' }}>
        <button className="btn-icon btn" onClick={() => navigate(-1)}><ChevronLeft size={20} /></button>
        <h1 className="page-title">{viewId ? 'View Invoice' : editId ? 'Edit Invoice' : duplicateId ? 'Duplicate Invoice' : 'New Invoice'}</h1>
      </div>

      <div className="page-content invoice-split-layout" style={{ paddingTop: 20, paddingLeft: 20, paddingRight: 20 }}>
        {err && (
          <div style={{ color: 'var(--danger)', fontSize: 13, marginBottom: 8 }}>
            {err}
            {suggestedNumber && (
              <span> Use <button type="button" onClick={() => { setValue('invoice_number', suggestedNumber); setErr(''); setSuggestedNumber(''); }} style={{ background: 'none', border: 'none', color: 'var(--accent)', cursor: 'pointer', fontWeight: 700, fontSize: 13, textDecoration: 'underline' }}>{suggestedNumber}</button>?</span>
            )}
          </div>
        )}
        <form onSubmit={handleSubmit(onSubmit)}>
          <fieldset disabled={!!viewId} style={{ border: 'none', padding: 0, margin: 0 }}>
            
            <div className="desktop-form-grid">
              <div className="form-group">
                <label className="form-label">Party *</label>
                <SearchCombobox value={watchPartyId || null} placeholder="Select party…" options={partyOptions} onChange={handlePartySelect} onSearch={setPartySearch} />
                {errors.party_id && <span className="form-error">{errors.party_id.message}</span>}
              </div>
              <div className="form-group"><label className="form-label">Invoice Date *</label><input className="form-input" type="date" {...register('invoice_date')} /></div>
              <div className="form-group"><label className="form-label">Due in Days</label><input className="form-input" type="number" placeholder="e.g. 30" {...register('due_days')} /></div>
              <div className="form-group"><label className="form-label">Invoice Number</label><input className="form-input" placeholder="Auto-generated if blank…" {...register('invoice_number')} /></div>
              <div className="form-group">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <label className="form-label" style={{ margin: 0 }}>Billing Address</label>
                  <button type="button" style={{ fontSize: 11, color: 'var(--accent)', background: 'none', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4 }} onClick={() => { setAddressSearch(''); setShowAddressPicker('billing'); }}><MapPin size={12} /> From Address Book</button>
                </div>
                <textarea className="form-textarea" rows={3} {...register('billing_address')} />
              </div>
              <div className="form-group">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <label className="form-label" style={{ margin: 0 }}>Shipping Address</label>
                  <button type="button" style={{ fontSize: 11, color: 'var(--accent)', background: 'none', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4 }} onClick={() => { setAddressSearch(''); setShowAddressPicker('shipping'); }}><MapPin size={12} /> From Address Book</button>
                </div>
                <textarea className="form-textarea" rows={3} {...register('shipping_address')} />
              </div>
              <div className="form-group full-width"><label className="form-label">Description / Remarks</label><textarea className="form-textarea" rows={2} placeholder="Goods/services description…" {...register('description')} /></div>
            </div>

            <div style={{ marginBottom: 24 }}>
              <h4 style={{ margin: '0 0 12px', fontSize: 16, color: 'var(--accent-light)', borderBottom: '1px solid var(--border)', paddingBottom: 8 }}>Line Items</h4>
              {fields.map((field, index) => (
                <div key={field.id} style={{ background: 'var(--bg-elevated)', padding: '16px 16px 4px', borderRadius: 12, marginBottom: 12, position: 'relative', border: '1px solid var(--border)' }}>
                  {index > 0 && <button type="button" onClick={() => remove(index)} style={{ position: 'absolute', top: 12, right: 12, background: 'var(--danger-bg)', border: 'none', color: 'var(--danger)', borderRadius: 8, padding: 4, cursor: 'pointer' }}><X size={16} /></button>}
                  <div className="item-row">
                    <div className="form-group" style={{ marginBottom: 12 }}>
                      <label className="form-label">Item Name</label>
                      <ItemAutocomplete value={watchItems[index]?.item_name || ''} onChange={(name, rate) => { setValue(`items.${index}.item_name`, name); if (rate !== undefined && rate > 0) setValue(`items.${index}.rate`, rate); }} />
                      {errors.items?.[index]?.item_name && <span className="form-error">{errors.items[index]?.item_name?.message}</span>}
                    </div>
                    <div className="item-row-fields">
                      <div className="form-group" style={{ flex: 1, marginBottom: 12 }}>
                        <label className="form-label">Qty / Meter</label>
                        <input className="form-input" type="number" step="0.01" {...register(`items.${index}.meter`)} />
                      </div>
                      <div className="form-group" style={{ flex: 1, marginBottom: 12 }}>
                        <label className="form-label">Rate</label>
                        <input className="form-input" type="number" step="0.01" {...register(`items.${index}.rate`)} />
                      </div>
                      <div className="form-group" style={{ flex: 1, marginBottom: 12 }}>
                        <label className="form-label">Total</label>
                        <div style={{ padding: '10px 12px', background: 'var(--bg-base)', borderRadius: 8, fontWeight: 700, color: 'var(--accent-light)', border: '1px solid var(--border)' }}>{formatCurrency((watchItems[index]?.meter || 0) * (watchItems[index]?.rate || 0))}</div>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
              <button type="button" className="btn btn-secondary" style={{ width: '100%' }} onClick={() => append({ item_name: '', meter: 0, rate: 0 })}><Plus size={16} /> Add Another Item</button>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 20, background: 'rgba(108,99,255,0.1)', borderRadius: 12, marginTop: 16, marginBottom: 16, border: '1px solid rgba(108,99,255,0.2)' }}>
              <span style={{ fontWeight: 600, color: 'var(--text-muted)', fontSize: 16 }}>Grand Total</span>
              <span style={{ fontSize: 24, fontWeight: 800, color: 'var(--accent-light)' }}>{formatCurrency(totalAmount)}</span>
            </div>

          </fieldset>

          {/* Delivery Challan Section (accessible in both view & edit modes) */}
          <div className="form-group full-width" style={{ marginTop: 8, marginBottom: 20 }}>
            <label className="form-label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>Delivery Challan</span>
              {uploadingChallan && (
                <span style={{ fontSize: 12, color: 'var(--accent)', fontWeight: 600 }}>
                  Uploading photo…
                </span>
              )}
            </label>

            {/* Native file inputs triggered via htmlFor labels (reliable on iOS WKWebView) */}
            <input
              type="file"
              accept="image/*"
              capture="environment"
              id="challan-camera"
              style={{ position: 'absolute', opacity: 0, width: 0, height: 0, pointerEvents: 'none' }}
              onChange={(e) => {
                if (e.target.files?.[0]) {
                  handleChallanUpload(e.target.files[0]);
                  e.target.value = '';
                }
              }}
            />
            <input
              type="file"
              accept="image/*,.pdf"
              id="challan-file"
              style={{ position: 'absolute', opacity: 0, width: 0, height: 0, pointerEvents: 'none' }}
              onChange={(e) => {
                if (e.target.files?.[0]) {
                  handleChallanUpload(e.target.files[0]);
                  e.target.value = '';
                }
              }}
            />

            {watch('delivery_challan_url') ? (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '12px 14px',
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--border)',
                  borderRadius: 12,
                  gap: 12,
                }}
              >
                <div
                  style={{ display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer', flex: 1, minWidth: 0 }}
                  onClick={() => setViewChallanModalUrl(watch('delivery_challan_url')!)}
                >
                  {watch('delivery_challan_url')?.toLowerCase().split('?')[0].endsWith('.pdf') ? (
                    <div
                      style={{
                        width: 48,
                        height: 48,
                        borderRadius: 8,
                        background: 'rgba(239, 68, 68, 0.12)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: 'var(--danger)',
                        flexShrink: 0,
                      }}
                    >
                      <FileText size={24} />
                    </div>
                  ) : (
                    <img
                      src={watch('delivery_challan_url')}
                      alt="Challan thumbnail"
                      style={{
                        width: 48,
                        height: 48,
                        borderRadius: 8,
                        objectFit: 'cover',
                        border: '1px solid var(--border)',
                        flexShrink: 0,
                      }}
                    />
                  )}
                  <div style={{ overflow: 'hidden' }}>
                    <p style={{ fontSize: 13, fontWeight: 700, margin: 0, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      Challan Attached
                    </p>
                    <p style={{ fontSize: 11, color: 'var(--accent)', fontWeight: 600, margin: '2px 0 0' }}>
                      Tap to view photo
                    </p>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexShrink: 0, flexWrap: 'wrap' }}>
                  {!viewId && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={scanningChallan}
                      style={{ padding: '6px 12px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 4, background: 'rgba(217, 154, 0, 0.14)', color: 'var(--accent-dark)', border: '1px solid rgba(217, 154, 0, 0.35)', fontWeight: 700 }}
                      onClick={() => handleScanChallan({ imageUrl: watch('delivery_challan_url')! })}
                    >
                      <Sparkles size={14} /> {scanningChallan ? 'Scanning…' : 'AI Scan'}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    style={{ padding: '6px 12px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                    onClick={() => setViewChallanModalUrl(watch('delivery_challan_url')!)}
                  >
                    <ImageIcon size={14} /> View
                  </button>
                  {!viewId && (
                    <button
                      type="button"
                      className="btn btn-sm btn-secondary"
                      style={{ padding: '6px 10px', fontSize: 12, color: 'var(--danger)' }}
                      onClick={() => { setValue('delivery_challan_url', ''); setScanResult(null); }}
                      title="Remove Challan"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              </div>
            ) : viewId ? (
              <p style={{ fontSize: 13, color: 'var(--text-muted)', fontStyle: 'italic', padding: '6px 0', margin: 0 }}>
                No delivery challan attached.
              </p>
            ) : (
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <label
                  htmlFor="challan-camera"
                  className="btn btn-secondary"
                  style={{
                    flex: 1,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                    cursor: uploadingChallan ? 'not-allowed' : 'pointer',
                    opacity: uploadingChallan ? 0.6 : 1,
                    padding: '10px 14px',
                    margin: 0,
                  }}
                >
                  <Camera size={16} /> Take Photo
                </label>
                <label
                  htmlFor="challan-file"
                  className="btn btn-secondary"
                  style={{
                    flex: 1,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                    cursor: uploadingChallan ? 'not-allowed' : 'pointer',
                    opacity: uploadingChallan ? 0.6 : 1,
                    padding: '10px 14px',
                    margin: 0,
                  }}
                >
                  <ImageIcon size={16} /> Upload File
                </label>
                <label
                  htmlFor="challan-ai-scan-input"
                  className="btn"
                  style={{
                    flex: 1,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                    cursor: scanningChallan ? 'not-allowed' : 'pointer',
                    opacity: scanningChallan ? 0.6 : 1,
                    padding: '10px 14px',
                    margin: 0,
                    background: 'rgba(217, 154, 0, 0.14)',
                    color: 'var(--accent-dark)',
                    border: '1px solid rgba(217, 154, 0, 0.35)',
                    fontWeight: 700,
                  }}
                >
                  <Sparkles size={16} /> {scanningChallan ? 'Scanning…' : 'AI Scan Challan'}
                </label>
                <input
                  id="challan-ai-scan-input"
                  type="file"
                  accept="image/*"
                  capture="environment"
                  style={{ display: 'none' }}
                  disabled={scanningChallan || uploadingChallan}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleScanChallan({ file: f });
                    e.target.value = '';
                  }}
                />
                {(uploadingChallan || scanningChallan) && <div className="spinner" style={{ width: 20, height: 20 }} />}
              </div>
            )}

            {/* AI Scan Suggestions Card */}
            {scanResult && !viewId && (
              <div style={{ marginTop: 12, padding: 12, borderRadius: 12, background: 'rgba(217, 154, 0, 0.06)', border: '1px solid rgba(217, 154, 0, 0.25)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, flexWrap: 'wrap', gap: 6 }}>
                  <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--accent-dark)', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <Sparkles size={14} /> AI Scan Suggestions ({scanResult.model_used})
                  </span>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {watch('delivery_challan_url') && (
                      <button
                        type="button"
                        className="action-pill-btn"
                        disabled={scanningChallan}
                        style={{ background: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border)' }}
                        onClick={() => handleScanChallan({ imageUrl: watch('delivery_challan_url')!, hd: true })}
                      >
                        {scanningChallan ? 'Scanning…' : 'Re-scan (HD)'}
                      </button>
                    )}
                    <button
                      type="button"
                      className="action-pill-btn"
                      style={{ background: 'rgba(16, 185, 129, 0.14)', color: 'var(--success)', border: '1px solid rgba(16, 185, 129, 0.3)' }}
                      onClick={() => {
                        if (scanResult.items?.length) {
                          const scanned = scanResult.items.map((it: any) => ({
                            item_name: it.suggested_item_name || it.raw_item_name || '',
                            meter: Number(it.meter) || 0,
                            rate: Number(it.rate) || 0,
                          }));
                          const existing = (watch('items') || []).filter((i: any) => i.item_name || i.meter);
                          setValue('items', [...existing, ...scanned]);
                        }
                      }}
                    >
                      + Append ({scanResult.items?.length || 0})
                    </button>
                    <button
                      type="button"
                      className="action-pill-btn"
                      style={{ background: 'var(--accent)', color: '#fff' }}
                      onClick={() => {
                        if (scanResult.items?.length) {
                          setValue('items', scanResult.items.map((it: any) => ({
                            item_name: it.suggested_item_name || it.raw_item_name || '',
                            meter: Number(it.meter) || 0,
                            rate: Number(it.rate) || 0,
                          })));
                        }
                      }}
                    >
                      Replace Items ({scanResult.items?.length || 0})
                    </button>
                  </div>
                </div>

                {scanResult.raw_party_name && (
                  <div style={{ marginBottom: 8 }}>
                    <p style={{ fontSize: 11.5, color: 'var(--text-secondary)', margin: '0 0 4px' }}>
                      Detected Party: <strong>{scanResult.raw_party_name}</strong>
                    </p>
                    {scanResult.suggested_parties?.length > 0 && (
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {scanResult.suggested_parties.map((sp: any) => (
                          <button
                            key={sp.id}
                            type="button"
                            className="action-pill-btn"
                            style={{
                              background: Number(watchPartyId) === Number(sp.id) ? 'var(--accent)' : 'var(--bg-card)',
                              color: Number(watchPartyId) === Number(sp.id) ? '#fff' : 'var(--text-primary)',
                              border: '1px solid var(--border)',
                            }}
                            onClick={() => {
                              setValue('party_id', Number(sp.id));
                              const fullParty = parties.find((p: any) => p.id === Number(sp.id));
                              if (fullParty) {
                                setValue('billing_address', [fullParty.billing_address_line1, fullParty.billing_address_line2, fullParty.billing_address_line3, fullParty.billing_city].filter(Boolean).join(', '));
                                setValue('shipping_address', [fullParty.shipping_address_line1, fullParty.shipping_address_line2, fullParty.shipping_address_line3, fullParty.shipping_city].filter(Boolean).join(', '));
                              }
                            }}
                          >
                            {sp.name} ({sp.score}%)
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {scanResult.items?.length > 0 && (
                  <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {scanResult.items.map((it: any, idx: number) => (
                      <div key={idx} style={{ background: 'var(--bg-card)', padding: '7px 9px', borderRadius: 8, border: '1px solid var(--border)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                          <span>
                            <strong>#{idx + 1} {it.suggested_item_name || it.raw_item_name}</strong>
                            {it.raw_item_name && it.suggested_item_name !== it.raw_item_name && (
                              <span style={{ color: 'var(--text-muted)' }}> (slip: "{it.raw_item_name}")</span>
                            )}
                          </span>
                          <span style={{ whiteSpace: 'nowrap', fontWeight: 600 }}>
                            {it.meter} m × ₹{it.rate} = {formatCurrency((Number(it.meter) || 0) * (Number(it.rate) || 0))}
                            {it.rate_source === 'party_history' && <span style={{ color: 'var(--success)', marginLeft: 4 }}>(last rate)</span>}
                          </span>
                        </div>
                        {it.item_suggestions?.length > 1 && (
                          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 5 }}>
                            {it.item_suggestions.map((sug: string) => (
                              <button
                                key={sug}
                                type="button"
                                className="action-pill-btn"
                                style={{
                                  fontSize: 10.5,
                                  padding: '2px 7px',
                                  background: it.suggested_item_name === sug ? 'var(--accent)' : 'var(--bg-elevated)',
                                  color: it.suggested_item_name === sug ? '#fff' : 'var(--text-secondary)',
                                  border: '1px solid var(--border)',
                                }}
                                onClick={() => {
                                  const nextItems = scanResult.items.map((row: any, rIdx: number) =>
                                    rIdx === idx ? { ...row, suggested_item_name: sug } : row
                                  );
                                  setScanResult({ ...scanResult, items: nextItems });
                                  if (watchItems?.[idx]) {
                                    setValue(`items.${idx}.item_name`, sug);
                                  }
                                }}
                              >
                                {sug}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, padding: '2px 4px', color: 'var(--text-primary)' }}>
                      <span>Total Scanned: {scanResult.items.length} items</span>
                      <span>
                        {scanResult.items.reduce((s: number, it: any) => s + (Number(it.meter) || 0), 0).toFixed(2)} m ·{' '}
                        {formatCurrency(scanResult.items.reduce((s: number, it: any) => s + (Number(it.meter) || 0) * (Number(it.rate) || 0), 0))}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {!viewId && (
            <button type="submit" className="btn btn-primary btn-full" disabled={loading || uploadingChallan} style={{ marginTop: 8 }}>
              {loading ? 'Processing…' : uploadingChallan ? 'Uploading Challan…' : 'Review & Save Invoice'}
            </button>
          )}
          {viewId && targetInvoice && (
            <div style={{ marginTop: 24 }}>
              <div style={{ display: 'flex', gap: 12, marginBottom: 24 }}>
                <button type="button" className="btn btn-secondary" style={{ flex: 1, color: 'var(--accent)' }} onClick={() => generateAndShareInvoice(targetInvoice, parties.find((p: any) => p.id === targetInvoice.party_id) || { name: targetInvoice.party_name || 'Unknown Party' })}>
                  <FileText size={16} /> Print Invoice
                </button>
              </div>

              {targetInvoice.allocations && targetInvoice.allocations.length > 0 && (
                <div style={{ background: 'var(--bg-card)', borderRadius: 'var(--radius-lg)', border: '1px solid var(--border)', overflow: 'hidden' }}>
                  <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--border)', background: 'var(--bg-elevated)' }}>
                    <h3 style={{ fontSize: 16, fontWeight: 700, margin: 0 }}>Payment History</h3>
                  </div>
                  <div style={{ padding: '16px 20px' }}>
                    {targetInvoice.allocations.map((alloc: any) => (
                      <div key={alloc.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '12px 0', borderBottom: '1px solid var(--border)' }}>
                        <div>
                          <p style={{ fontWeight: 600, fontSize: 14 }}>{formatCurrency(alloc.allocated_amount)}</p>
                          <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                            {formatDate(alloc.payment_date || alloc.created_at)}
                            {alloc.payment_mode ? ` • ${alloc.payment_mode}` : (alloc.journal_id ? ' • Journal Adj' : '')}
                          </p>
                        </div>
                        {alloc.note && <div style={{ fontSize: 12, color: 'var(--text-muted)', textAlign: 'right', maxWidth: '40%' }}>{alloc.note}</div>}
                      </div>
                    ))}
                    <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 12, fontWeight: 700 }}>
                      <span>Balance Due</span>
                      <span style={{ color: targetInvoice.balance_due > 0 ? 'var(--danger)' : 'var(--success)' }}>
                        {formatCurrency(targetInvoice.balance_due)}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </form>
      </div>

      {showAddressPicker && (
        <div className="modal-overlay" onClick={() => setShowAddressPicker(null)}>
          <div className="modal-sheet" style={{ height: '80vh', display: 'flex', flexDirection: 'column' }} onClick={e => e.stopPropagation()}>
            <div className="modal-handle" />
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
              <h2 className="modal-title" style={{ margin: 0 }}>Select {showAddressPicker === 'billing' ? 'Billing' : 'Shipping'} Address</h2>
              <button className="btn btn-sm btn-primary" onClick={() => setShowNewAddressForm(true)}><Plus size={14} /> New</button>
            </div>
            <div className="search-bar" style={{ margin: '0 0 16px' }}>
              <Search size={16} />
              <input placeholder="Search…" value={addressSearch} onChange={e => setAddressSearch(e.target.value)} autoFocus />
              {addressSearch && <button onClick={() => setAddressSearch('')} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}><X size={14} /></button>}
            </div>
            <div style={{ flex: 1, overflowY: 'auto' }}>
              {(Array.isArray(addressEntries) ? addressEntries : []).map((entry: any) => (
                <div key={entry.id} onClick={() => handleAddressSelect(entry, showAddressPicker!)} style={{ padding: '14px 4px', borderBottom: '1px solid var(--border)', cursor: 'pointer' }}>
                  <p style={{ fontWeight: 600, fontSize: 14 }}>{entry.name}</p>
                  <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>{[entry.address_line1, entry.address_line2, entry.city].filter(Boolean).join(', ')}</p>
                  {entry.phone && <p style={{ fontSize: 11, color: 'var(--accent)', marginTop: 2 }}>{entry.phone}</p>}
                </div>
              ))}
            </div>
            <button className="btn btn-secondary" style={{ marginTop: 12 }} onClick={() => setShowAddressPicker(null)}>Cancel</button>
          </div>
        </div>
      )}

      {showNewAddressForm && <AddressFormModal initial={null} onClose={() => setShowNewAddressForm(false)} onSuccess={() => { setShowNewAddressForm(false); qc.invalidateQueries(); }} />}

      {showSummaryModal && pendingSubmitData && (
        <div className="modal-overlay" onClick={() => setShowSummaryModal(false)}>
          <div className="modal-sheet" onClick={e => e.stopPropagation()} style={{ height: 'auto', maxHeight: '90vh', padding: 24 }}>
            <h2 style={{ fontSize: 20, fontWeight: 800, marginBottom: 16 }}>Review Invoice Details</h2>
            <div style={{ background: 'var(--bg-elevated)', borderRadius: 'var(--radius-md)', padding: 16, marginBottom: 20, border: '1px solid var(--border)', fontSize: 13, lineHeight: 1.6 }}>
              <p><strong>Party:</strong> {parties.find((p: any) => p.id === pendingSubmitData.party_id)?.name}</p>
              <p><strong>Date:</strong> {formatDate(pendingSubmitData.invoice_date)}</p>
              <p><strong>Items:</strong> {pendingSubmitData.items.length}</p>
              <p><strong>Grand Total:</strong> <span style={{ color: 'var(--accent)', fontWeight: 700, fontSize: 16 }}>{formatCurrency(pendingSubmitData.items.reduce((s, i) => s + (i.meter * i.rate), 0))}</span></p>
            </div>
            <div style={{ display: 'flex', gap: 12 }}>
              <button className="btn btn-secondary" style={{ flex: 1 }} onClick={() => setShowSummaryModal(false)}>Edit Form</button>
              <button className="btn btn-primary" style={{ flex: 1 }} onClick={confirmSubmit} disabled={loading}>{loading ? 'Saving…' : 'Confirm & Save'}</button>
            </div>
          </div>
        </div>
      )}

      <ImageViewerModal
        isOpen={!!viewChallanModalUrl}
        onClose={() => setViewChallanModalUrl(null)}
        imageUrl={viewChallanModalUrl}
        title="Delivery Challan"
      />
    </div>
  );
}
