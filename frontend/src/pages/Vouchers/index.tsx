import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Plus, Undo2, History } from 'lucide-react';
import { vouchersApi } from '../../api/endpoints';
import { formatCurrency, formatDateShort } from '../../utils/format';

export default function VouchersList() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [voucherType, setVoucherType] = useState('');
  const [historyVoucherId, setHistoryVoucherId] = useState<number | null>(null);
  const [page, setPage] = useState(0);
  const PAGE_SIZE = 50;

  const { data, isLoading } = useQuery({
    queryKey: ['vouchers', voucherType, page],
    queryFn: () => vouchersApi.list(voucherType, page * PAGE_SIZE, PAGE_SIZE).then(r => r.data),
  });

  const vouchers = data?.items || [];
  const total = data?.total || 0;

  const reverseMutation = useMutation({
    mutationFn: (id: number) => vouchersApi.reverse(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['vouchers'] });
      alert('Voucher reversed successfully.');
    },
    onError: (err: any) => alert(err.response?.data?.detail || 'Failed to reverse voucher')
  });

  return (
    <div className="page-content">
      <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h1 className="page-title">Vouchers</h1>
          <p className="page-subtitle">{total} total entries</p>
        </div>
      </div>

      <div className="search-bar" style={{ display: 'flex', gap: 8, background: 'none', padding: 0 }}>
        <select 
          value={voucherType} 
          onChange={e => { setVoucherType(e.target.value); setPage(0); }}
          style={{ flex: 1, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 16, padding: '12px 16px', outline: 'none', cursor: 'pointer' }}
        >
          <option value="">All Voucher Types</option>
          <option value="JOURNAL">Journal (JV)</option>
          <option value="CREDIT_NOTE">Credit Note (Sales Return)</option>
          <option value="DEBIT_NOTE">Debit Note (Purchase Return)</option>
          <option value="CONTRA">Contra</option>
          <option value="SALE">Sale</option>
          <option value="RECEIPT">Receipt</option>
          <option value="PURCHASE">Purchase</option>
          <option value="PAYMENT">Payment</option>
        </select>
        
        <button 
          className="btn btn-primary" 
          onClick={() => navigate('/vouchers/journal')}
          style={{ borderRadius: 16, padding: '0 16px' }}
        >
          <Plus size={18} /> New
        </button>
      </div>

      <div className="content-area" style={{ padding: '0 20px', marginTop: 16 }}>
        {isLoading ? (
          <div style={{ textAlign: 'center', padding: 24 }}><div className="spinner" /></div>
        ) : vouchers.length === 0 ? (
          <div className="empty-state">
            <p>No vouchers found.</p>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {vouchers.map((v: any) => {
              // Calculate total debit
              const amount = v.lines?.reduce((sum: number, line: any) => sum + (Number(line.debit) || 0), 0) || 0;
              const partyLines = (v.lines || []).filter((l: any) => l.party_name);
              const uniqueParties = Array.from(
                new Map(partyLines.map((l: any) => [l.party_id, { id: l.party_id, name: l.party_name }])).values()
              ) as { id: number; name: string }[];
              
              return (
                <div key={v.id} className="card" style={{ padding: 16, opacity: v.status === 'REVERSED' || v.status === 'CANCELLED' ? 0.6 : 1 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span style={{ 
                          fontSize: 10, 
                          fontWeight: 700, 
                          background: v.voucher_type === 'JOURNAL' ? 'rgba(99,102,241,0.1)' : 'rgba(255,138,138,0.1)', 
                          color: v.voucher_type === 'JOURNAL' ? 'var(--accent)' : 'var(--danger)',
                          padding: '2px 6px', 
                          borderRadius: 4 
                        }}>
                          {v.voucher_type}
                        </span>
                        <p style={{ fontWeight: 600, fontSize: 13 }}>{v.series ? `${v.series}-` : ''}{v.number || `#${v.id}`}</p>
                      </div>
                      {uniqueParties.length > 0 && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                          {uniqueParties.map((pt) => (
                            <button
                              key={pt.id}
                              type="button"
                              onClick={() => navigate(`/parties/${pt.id}`)}
                              style={{
                                background: 'none',
                                border: 'none',
                                padding: 0,
                                fontSize: 15,
                                fontWeight: 700,
                                color: 'var(--text-primary)',
                                cursor: 'pointer',
                                textAlign: 'left',
                                wordBreak: 'break-word',
                              }}
                            >
                              {pt.name}
                            </button>
                          ))}
                        </div>
                      )}
                      <p style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 4 }}>{formatDateShort(v.voucher_date)}</p>
                    </div>
                    <div style={{ textAlign: 'right', flexShrink: 0 }}>
                      <p style={{ fontWeight: 700, fontSize: 15, color: 'var(--text)' }}>
                        {formatCurrency(amount)}
                      </p>
                      <p style={{ fontSize: 11, color: v.status === 'REVERSED' ? 'var(--danger)' : 'var(--success)', marginTop: 2, fontWeight: 600 }}>{v.status}</p>
                    </div>
                  </div>
                  
                  {v.narration && (
                    <p style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 12, fontStyle: 'italic', background: 'var(--bg-body)', padding: '6px 8px', borderRadius: 6 }}>
                      {v.narration}
                    </p>
                  )}
                  
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 12 }}>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      {v.lines?.length} lines recorded.
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button 
                        className="btn btn-sm" 
                        onClick={() => setHistoryVoucherId(v.id)}
                        style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 4, padding: '4px 8px', background: 'var(--bg-elevated)' }}
                      >
                        <History size={14} /> History
                      </button>
                      {v.status === 'POSTED' && (
                        <button 
                          className="btn btn-secondary btn-sm" 
                          onClick={() => {
                            if (window.confirm("Are you sure you want to reverse this voucher? This will post a counter-entry.")) {
                              reverseMutation.mutate(v.id);
                            }
                          }}
                          disabled={reverseMutation.isPending}
                          style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 4, padding: '4px 8px' }}
                        >
                          <Undo2 size={14} /> Reverse
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      
      {/* Spacer for bottom nav */}
      <div style={{ height: 100 }} />

      {/* History Modal */}
      {historyVoucherId && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 1000, display: 'flex', justifyContent: 'center', alignItems: 'flex-end', background: 'rgba(0,0,0,0.5)' }}>
          <div style={{ background: 'var(--surface)', width: '100%', maxWidth: 500, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: '24px 20px', maxHeight: '80vh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <h3 style={{ fontSize: 16, fontWeight: 700 }}>Voucher History</h3>
              <button onClick={() => setHistoryVoucherId(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}>
                ✕
              </button>
            </div>
            
            <VoucherHistoryList voucherId={historyVoucherId} />
          </div>
        </div>
      )}
    </div>
  );
}

function VoucherHistoryList({ voucherId }: { voucherId: number }) {
  const { data: logs, isLoading } = useQuery({
    queryKey: ['voucher-history', voucherId],
    queryFn: () => vouchersApi.getHistory(voucherId).then(r => r.data)
  });

  if (isLoading) return <div style={{ padding: 20, textAlign: 'center' }}>Loading history...</div>;
  if (!logs || logs.length === 0) return <div style={{ padding: 20, textAlign: 'center', color: 'var(--text-muted)' }}>No history found for this voucher.</div>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {logs.map((l: any) => (
        <div key={l.id} style={{ padding: 12, background: 'var(--bg-card)', borderRadius: 8, border: '1px solid var(--border)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--accent)' }}>{l.action}</span>
            <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{new Date(l.created_at).toLocaleString()}</span>
          </div>
          <div style={{ fontSize: 12 }}>
            <span style={{ color: 'var(--text-secondary)' }}>By: </span>
            <span style={{ fontWeight: 600 }}>{l.username}</span>
          </div>
          {l.after_json && (
            <div style={{ marginTop: 8, fontSize: 11, background: 'var(--bg-body)', padding: 8, borderRadius: 4, fontFamily: 'monospace', color: 'var(--text-muted)' }}>
              {l.after_json}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
