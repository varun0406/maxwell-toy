import { api } from './client';

// ── Auth ────────────────────────────────────────────────────────────────────
export const authApi = {
  register: (data: { username: string; email?: string; password: string }) =>
    api.post('/auth/register', data),
  login: (data: { username: string; password: string }) =>
    api.post('/auth/login', data),
  me: () => api.get('/auth/me'),
  logout: () => api.post('/auth/logout'),
};

// ── Users ───────────────────────────────────────────────────────────────────
export const usersApi = {
  list: () => api.get('/users/'),
  updateStatus: (id: number, is_active: boolean) => api.put(`/users/${id}?is_active=${is_active}`),
  resetPin: (id: number, new_pin: string) => api.put(`/users/${id}/pin`, { new_pin }),
};

// ── Parties ─────────────────────────────────────────────────────────────────
export const partiesApi = {
  list: (search?: string, skip: number = 0, limit: number = 1000000, unpaidOnly: boolean = false, agent?: string, sort?: string) =>
    api.get('/parties/', { params: { ...(search ? { search } : {}), skip, limit, ...(unpaidOnly ? { unpaid_only: true } : {}), ...(agent ? { agent } : {}), ...(sort ? { sort } : {}) } }),
  create: (data: unknown) => api.post('/parties/', data),
  get: (id: number) => api.get(`/parties/${id}`),
  update: (id: number, data: unknown) => api.put(`/parties/${id}`, data),
  delete: (id: number) => api.delete(`/parties/${id}`),
  ledger: (id: number, fromDate?: string, toDate?: string) => 
    api.get(`/parties/${id}/ledger`, { params: { ...(fromDate ? { from_date: fromDate } : {}), ...(toDate ? { to_date: toDate } : {}) } }),
  addJournalEntry: (id: number, data: { amount: number; entry_date: string; description: string; account_id?: number; invoice_id?: number }) =>
    api.post(`/parties/${id}/journal`, data),
  getJournalEntry: (journalId: number) => api.get(`/parties/journal/${journalId}`),
  updateJournalEntry: (journalId: number, data: { amount?: number; entry_date?: string; description?: string; account_id?: number | null; invoice_id?: number | null }) =>
    api.put(`/parties/journal/${journalId}`, data),
  reverseJournalEntry: (journalId: number) => api.post(`/parties/journal/${journalId}/reverse`),
  deleteJournalEntry: (journalId: number) => api.delete(`/parties/journal/${journalId}`),
  unallocatedCredits: (id: number) => api.get(`/parties/${id}/unallocated-credits`),
  allocateJournal: (journalId: number, allocations: { invoice_id: number; allocated_amount: number }[]) =>
    api.post(`/parties/journal/${journalId}/allocate`, allocations),
  itemRates: (id: number) => api.get(`/parties/${id}/item-rates`),
  itemHistory: (id: number, itemName: string) => api.get(`/parties/${id}/item-rates/${encodeURIComponent(itemName)}`),
};

// ── Invoices ─────────────────────────────────────────────────────────────────
export const invoicesApi = {
  list: (
    partyId?: number,
    unpaidOnly?: boolean,
    search?: string,
    skip: number = 0,
    limit: number = 1000000,
    fromDate?: string,   // F4
    toDate?: string,     // F4
    minAmount?: number,  // F19
    maxAmount?: number,  // F19
    agentName?: string,
  ) =>
    api.get('/invoices/', {
      params: {
        ...(partyId && { party_id: partyId }),
        ...(unpaidOnly && { unpaid_only: true }),
        ...(search ? { search } : {}),
        ...(agentName ? { agent_name: agentName } : {}),
        skip,
        limit,
        ...(fromDate ? { from_date: fromDate } : {}),
        ...(toDate ? { to_date: toDate } : {}),
        ...(minAmount != null ? { min_amount: minAmount } : {}),
        ...(maxAmount != null ? { max_amount: maxAmount } : {}),
      },
    }),
  create: (data: unknown) => api.post('/invoices/', data),
  get: (id: number) => api.get(`/invoices/${id}`),
  update: (id: number, data: unknown) => api.put(`/invoices/${id}`, data),
  delete: (id: number) => api.delete(`/invoices/${id}`),
  upload: (file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return api.post('/invoices/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },
};

// ── Delivery Challans ────────────────────────────────────────────────────────
export const challansApi = {
  list: (status: string = 'ALL', partyId?: number, search?: string, skip: number = 0, limit: number = 100) =>
    api.get('/challans/', {
      params: {
        status,
        ...(partyId ? { party_id: partyId } : {}),
        ...(search ? { search } : {}),
        skip,
        limit,
      },
    }),
  create: (data: { image_url: string; party_id?: number; party_name?: string; challan_number?: string; notes?: string }) =>
    api.post('/challans/', data),
  linkInvoice: (challanId: number, invoiceId: number) =>
    api.post(`/challans/${challanId}/link?invoice_id=${invoiceId}`),
  delete: (challanId: number) =>
    api.delete(`/challans/${challanId}`),
  scan: (opts: { file?: File; imageUrl?: string; hd?: boolean }) => {
    const formData = new FormData();
    if (opts.file) formData.append('file', opts.file);
    if (opts.imageUrl) formData.append('image_url', opts.imageUrl);
    if (opts.hd) formData.append('hd', 'true');
    return api.post('/challans/scan', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },
};

// ── Payments ─────────────────────────────────────────────────────────────────
export const paymentsApi = {
  list: (
    partyId?: number,
    search?: string,
    skip: number = 0,
    limit: number = 1000000,
    fromDate?: string,  // F17
    toDate?: string,    // F17
  ) =>
    api.get('/payments/', {
      params: {
        ...(partyId && { party_id: partyId }),
        ...(search ? { search } : {}),
        skip,
        limit,
        ...(fromDate ? { from_date: fromDate } : {}),
        ...(toDate ? { to_date: toDate } : {}),
      },
    }),
  create: (data: unknown) => api.post('/payments/', data),
  get: (id: number) => api.get(`/payments/${id}`),
  update: (id: number, data: unknown) => api.put(`/payments/${id}`, data),  // F13
  allocate: (id: number, data: unknown) => api.post(`/payments/${id}/allocate`, data),
  delete: (id: number, reason: string = 'Entry Error') =>  // F9: reason
    api.delete(`/payments/${id}`, { data: { reason } }),
};

// ── Analytics ─────────────────────────────────────────────────────────────────
export const analyticsApi = {
  summary: () => api.get('/analytics/summary'),
  parties: (search?: string, skip: number = 0, limit: number = 1000000) => 
    api.get('/analytics/parties', { params: { ...(search ? { search } : {}), skip, limit } }),
  party: (id: number) => api.get(`/analytics/party/${id}`),
  aging: (search?: string, skip: number = 0, limit: number = 1000000) => 
    api.get('/analytics/aging', { params: { ...(search ? { search } : {}), skip, limit } }),
  collectionsByMode: (fromDate?: string, toDate?: string) =>  // F12
    api.get('/analytics/collections-by-mode', { params: { ...(fromDate ? { from_date: fromDate } : {}), ...(toDate ? { to_date: toDate } : {}) } }),
  byAgent: () => api.get('/analytics/by-agent'),
  byArea: () => api.get('/analytics/by-area'),
  cashflow: () => api.get('/analytics/cashflow'),
  executiveSummary: () => api.get('/analytics/executive-summary'),
  fabricMetrics: () => api.get('/analytics/fabric-metrics'),
  exportPartyBalances: (partyId?: number) => api.get('/analytics/party-balances/csv', { params: partyId ? { party_id: partyId } : {}, responseType: 'blob' }),
  exportBillBalances: (partyId?: number) => api.get('/analytics/bill-balances/csv', { params: partyId ? { party_id: partyId } : {}, responseType: 'blob' }),
  exportPaymentLedger: (partyId?: number) => api.get('/analytics/payment-ledger/csv', { params: partyId ? { party_id: partyId } : {}, responseType: 'blob' }),
  trialBalance: (asOf?: string) => api.get('/analytics/trial-balance', { params: asOf ? { as_of: asOf } : {} }),
};

// ── Address Book ─────────────────────────────────────────────────────────────
export const addressBookApi = {
  list: (search?: string) => api.get('/address-book/', { params: search ? { search } : {} }),
  create: (data: unknown) => api.post('/address-book/', data),
  update: (id: number, data: unknown) => api.put(`/address-book/${id}`, data),
  delete: (id: number) => api.delete(`/address-book/${id}`),
};

// ── Item Master ───────────────────────────────────────────────────────────────
export const itemsApi = {
  search: (q: string) => api.get('/items/', { params: { search: q } }),
  upsert: (data: { item_name: string; default_rate?: number }) => api.post('/items/upsert', data),
  delete: (id: number) => api.delete(`/items/${id}`),
};

// ── Account Masters (Cash Discount, Dalali, etc.) ─────────────────────────────
export const accountsApi = {
  list: (q?: string) => api.get('/accounts/', { params: q ? { q } : {} }),
  get: (id: number) => api.get(`/accounts/${id}`),
  entries: (id: number, skip: number = 0, limit: number = 50) =>
    api.get(`/accounts/${id}/entries`, { params: { skip, limit } }),
  create: (data: { name: string; group_name?: string }) => api.post('/accounts/', data),
};

// ── Vouchers (Phase 1 Accounting Core) ────────────────────────────────────────
export const vouchersApi = {
  list: (voucher_type?: string, skip: number = 0, limit: number = 50) => 
    api.get('/vouchers/', { params: { ...(voucher_type ? { voucher_type } : {}), skip, limit } }),
  create: (data: unknown) => api.post('/vouchers/', data),
  salesReturn: (data: unknown) => api.post('/vouchers/sales-return', data),
  reverse: (id: number) => api.post(`/vouchers/${id}/reverse`),
  getHistory: (id: number) => api.get(`/vouchers/${id}/history`),
};

export const chartOfAccountsApi = {
  list: (account_type?: string, q?: string) => 
    api.get('/chart-of-accounts/', { params: { ...(account_type ? { account_type } : {}), ...(q ? { q } : {}) } }),
  create: (data: unknown) => api.post('/chart-of-accounts/', data),
};

export const settingsApi = {
  get: () => api.get('/settings/'),
  update: (data: any) => api.post('/settings/', data),
};
