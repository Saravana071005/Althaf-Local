import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Download,
  FileText,
  IndianRupee,
  Pencil,
  Phone,
  RefreshCw,
  Search,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  Users,
} from 'lucide-react';
import {
  formatCurrency,
  formatOrderDate,
  formatOrderDateTime,
  formatOrderType,
  formatTableNoBadge,
} from '../../../../shared/utils/formatters.js';
import EmptyState from '../components/EmptyState';
import { OrderStatusBadge, PaymentStatusBadge } from '../components/StatusBadges';
import { useAdmin } from '../context/AdminContext';
import {
  downloadCompleteCustomersHistoryPdf,
  downloadCustomerListPdf,
  downloadIndividualCustomerHistoryPdf,
} from '../utils/pdfExport';

export default function CustomersPage() {
  const {
    customers,
    customerSummary,
    customerPagination,
    loadCustomers,
    updateCustomerDetails,
    deleteCustomerRecord,
    fetchCustomerHistory,
    fetchAllCustomersHistory,
    showToast,
  } = useAdmin();

  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [refreshing, setRefreshing] = useState(false);
  const [expandedId, setExpandedId] = useState(null);
  const [historyByCustomer, setHistoryByCustomer] = useState({});
  const [loadingHistoryId, setLoadingHistoryId] = useState('');
  const [exportingPdf, setExportingPdf] = useState('');
  const [editingCustomer, setEditingCustomer] = useState(null);
  const [editForm, setEditForm] = useState({
    name: '',
    orderUpdatesConsent: true,
    marketingConsent: false,
    spiceLevel: '',
    dietaryNotes: '',
  });
  const [savingEdit, setSavingEdit] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(() => {
      loadCustomers(search, { page, limit: 25 }).catch(() => {});
    }, search ? 280 : 0);
    return () => window.clearTimeout(t);
  }, [loadCustomers, page, search]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await loadCustomers(search, { page, limit: 25 });
      if (expandedId) {
        const res = await fetchCustomerHistory(expandedId);
        setHistoryByCustomer((prev) => ({
          ...prev,
          [expandedId]: res.orders || [],
        }));
      }
      showToast('Customer directory refreshed.', 'success');
    } catch (err) {
      showToast(err.message || 'Unable to refresh customer details.', 'error');
    } finally {
      setRefreshing(false);
    }
  }, [expandedId, fetchCustomerHistory, loadCustomers, page, search, showToast]);

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return customers;
    const compactDigits = q.replace(/[\s+-]/g, '').replace(/^91(?=[6-9]\d{9}$)/, '');
    return customers.filter((c) => {
      const nameMatch =
        String(c.name || '').toLowerCase().includes(q) ||
        (c.alternateNames || []).some((n) => String(n || '').toLowerCase().includes(q));
      const mobMatch =
        String(c.mobileNumber || '').includes(q) ||
        (compactDigits && String(c.mobileNumber || '').includes(compactDigits));
      return nameMatch || mobMatch;
    });
  }, [customers, search]);

  const handleOpenEdit = (customer) => {
    setEditingCustomer(customer);
    setEditForm({
      name: customer.name || '',
      orderUpdatesConsent: customer.orderUpdatesConsent !== false,
      marketingConsent: Boolean(customer.marketingConsent),
      spiceLevel: customer.preferences?.spiceLevel || '',
      dietaryNotes: customer.preferences?.dietaryNotes || '',
    });
  };

  const handleSaveCustomerEdit = async (e) => {
    e.preventDefault();
    if (!editingCustomer) return;
    setSavingEdit(true);
    try {
      await updateCustomerDetails(editingCustomer._id, {
        name: editForm.name,
        orderUpdatesConsent: editForm.orderUpdatesConsent,
        marketingConsent: editForm.marketingConsent,
        preferences: {
          spiceLevel: editForm.spiceLevel,
          dietaryNotes: editForm.dietaryNotes,
        },
      });
      setEditingCustomer(null);
    } catch (err) {
      showToast(err.message || 'Unable to update customer record.', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteCustomerPii = async (customer) => {
    const ok = window.confirm(
      `Erase personal details for "${customer.name}" (${customer.mobileNumber})?\n\nThis removes the customer profile and anonymizes personal name/mobile on linked orders while preserving billing totals for accounting.`
    );
    if (!ok) return;
    try {
      await deleteCustomerRecord(customer._id);
      if (expandedId === customer._id) {
        setExpandedId(null);
      }
    } catch (err) {
      showToast(err.message || 'Failed to delete customer PII.', 'error');
    }
  };

  const handleToggleExpand = async (customer) => {
    const cid = customer._id;
    if (expandedId === cid) {
      setExpandedId(null);
      return;
    }

    setExpandedId(cid);
    setLoadingHistoryId(cid);
    try {
      const res = await fetchCustomerHistory(cid);
      setHistoryByCustomer((prev) => ({
        ...prev,
        [cid]: res.orders || [],
      }));
    } catch (err) {
      showToast(err.message || 'Failed to load customer order history.', 'error');
    } finally {
      setLoadingHistoryId('');
    }
  };

  const handleExportCustomerList = async () => {
    if (exportingPdf) return;
    setExportingPdf('list');
    try {
      await downloadCustomerListPdf({
        customers: filteredCustomers,
        summary: {
          totalCustomers: filteredCustomers.length,
          totalOrders: filteredCustomers.reduce((s, c) => s + Number(c.totalOrders || 0), 0),
          totalRevenue: filteredCustomers.reduce((s, c) => s + Number(c.totalAmountSpent || 0), 0),
          repeatCustomers: filteredCustomers.filter((c) => Number(c.totalOrders) > 1).length,
        },
      });
      showToast('Downloaded Customer List PDF.', 'success');
    } catch (err) {
      showToast(err.message || 'Failed to export Customer List PDF.', 'error');
    } finally {
      setExportingPdf('');
    }
  };

  const handleExportIndividualCustomer = async (customer) => {
    if (exportingPdf) return;
    setExportingPdf(`ind:${customer._id}`);
    try {
      const data = await fetchCustomerHistory(customer._id);
      setHistoryByCustomer((prev) => ({
        ...prev,
        [customer._id]: data.orders || [],
      }));
      await downloadIndividualCustomerHistoryPdf({
        customer: data.customer || customer,
        orders: data.orders || [],
      });
      showToast(`Downloaded order history PDF for ${customer.name}.`, 'success');
    } catch (err) {
      showToast(err.message || 'Failed to export customer PDF.', 'error');
    } finally {
      setExportingPdf('');
    }
  };

  const handleExportCompleteHistory = async () => {
    if (exportingPdf) return;
    setExportingPdf('all');
    try {
      const data = await fetchAllCustomersHistory();
      await downloadCompleteCustomersHistoryPdf({
        entries: data.entries || [],
        summary: data.summary || {},
      });
      showToast('Downloaded Complete Customer Order History PDF.', 'success');
    } catch (err) {
      showToast(err.message || 'Failed to export complete history PDF.', 'error');
    } finally {
      setExportingPdf('');
    }
  };

  return (
    <div>
      {/* KPI Overview */}
      <div className="kpi-grid">
        <div className="card kpi-card">
          <div className="kpi-card__top">
            <span className="kpi-card__label">Unique Customers</span>
            <span className="kpi-card__icon"><Users size={17} /></span>
          </div>
          <div className="kpi-card__value">{customerSummary.totalCustomers}</div>
          <div className="kpi-card__sub">Deduplicated by normalized mobile</div>
        </div>

        <div className="card kpi-card">
          <div className="kpi-card__top">
            <span className="kpi-card__label">Linked Orders</span>
            <span className="kpi-card__icon"><ShoppingBag size={17} /></span>
          </div>
          <div className="kpi-card__value">{customerSummary.totalOrders}</div>
          <div className="kpi-card__sub">Dining customer transactions</div>
        </div>

        <div className="card kpi-card">
          <div className="kpi-card__top">
            <span className="kpi-card__label">Customer Revenue</span>
            <span className="kpi-card__icon"><IndianRupee size={17} /></span>
          </div>
          <div className="kpi-card__value">{formatCurrency(customerSummary.totalRevenue)}</div>
          <div className="kpi-card__sub">Cumulative customer spend</div>
        </div>

        <div className="card kpi-card">
          <div className="kpi-card__top">
            <span className="kpi-card__label">Repeat Diners</span>
            <span className="kpi-card__icon"><Phone size={17} /></span>
          </div>
          <div className="kpi-card__value">{customerSummary.repeatCustomers}</div>
          <div className="kpi-card__sub">2+ dining orders completed</div>
        </div>
      </div>

      {/* Search & PDF Export Actions */}
      <div
        className="card"
        style={{
          padding: '1rem 1.15rem',
          marginBottom: '1.15rem',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.75rem',
        }}
      >
        <div className="search-input-wrap" style={{ maxWidth: 340 }}>
          <Search size={16} className="search-input-wrap__icon" />
          <input
            type="search"
            className="input-field search-input-wrap__input"
            placeholder="Search by customer name or mobile..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search customers by name or mobile"
          />
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={handleRefresh}
            disabled={refreshing}
          >
            <RefreshCw size={14} className={refreshing ? 'spin-icon' : ''} /> Refresh
          </button>

          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={Boolean(exportingPdf)}
            onClick={handleExportCustomerList}
          >
            <Download size={14} />
            {exportingPdf === 'list' ? 'Generating PDF...' : 'Download Customer List PDF'}
          </button>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={Boolean(exportingPdf)}
            onClick={handleExportCompleteHistory}
          >
            <FileText size={14} />
            {exportingPdf === 'all' ? 'Generating PDF...' : 'Download Complete History PDF'}
          </button>
        </div>
      </div>

      {/* Customer Directory Table with Expandable Order History */}
      {filteredCustomers.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No customers found"
          description="Dining guests who submit their Name and Mobile Number during checkout appear here automatically without duplicates."
        />
      ) : (
        <div className="card" style={{ overflow: 'hidden' }}>
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Customer Name</th>
                  <th>Mobile Number</th>
                  <th>Total Orders</th>
                  <th>Total Spent</th>
                  <th>Last Order</th>
                  <th style={{ textAlign: 'right' }}>History</th>
                </tr>
              </thead>
              <tbody>
                {filteredCustomers.map((customer) => {
                  const isExpanded = expandedId === customer._id;
                  const custOrders = historyByCustomer[customer._id] || [];
                  const isLoadingCust = loadingHistoryId === customer._id;

                  return (
                    <React.Fragment key={customer._id}>
                      <tr>
                        <td>
                          <button
                            type="button"
                            onClick={() => handleToggleExpand(customer)}
                            aria-expanded={isExpanded}
                            aria-label={`Toggle order history for ${customer.name}`}
                            style={{
                              background: 'transparent',
                              border: 'none',
                              padding: 0,
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.5rem',
                              textAlign: 'left',
                              color: 'var(--brand-navy)',
                              fontWeight: 700,
                              fontSize: '0.94rem',
                            }}
                          >
                            <span
                              style={{
                                width: 24,
                                height: 24,
                                borderRadius: 6,
                                background: isExpanded ? 'var(--brand-navy)' : 'var(--brand-navy-tint)',
                                color: isExpanded ? '#FFFFFF' : 'var(--brand-navy)',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flexShrink: 0,
                              }}
                            >
                              {isExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                            </span>
                            <span>
                              {customer.name}
                              {customer.alternateNames?.length ? (
                                <span
                                  style={{
                                    display: 'block',
                                    fontSize: '0.74rem',
                                    fontWeight: 500,
                                    color: 'var(--text-secondary)',
                                  }}
                                >
                                  Also ordered as: {customer.alternateNames.join(', ')}
                                </span>
                              ) : null}
                            </span>
                          </button>
                        </td>
                        <td>
                          <strong style={{ fontVariantNumeric: 'tabular-nums', color: 'var(--brand-navy)' }}>
                            {customer.mobileNumber}
                          </strong>
                        </td>
                        <td>
                          <span className="badge badge-silver">
                            {customer.totalOrders} {customer.totalOrders === 1 ? 'Order' : 'Orders'}
                          </span>
                        </td>
                        <td>
                          <strong style={{ color: 'var(--brand-navy)' }}>
                            {formatCurrency(customer.totalAmountSpent)}
                          </strong>
                        </td>
                        <td style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                          <div>{formatOrderDateTime(customer.lastOrderDate)}</div>
                          <div style={{ fontSize: '0.74rem' }}>First: {formatOrderDate(customer.firstOrderDate)}</div>
                        </td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <div style={{ display: 'inline-flex', gap: '0.4rem' }}>
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() => handleToggleExpand(customer)}
                            >
                              {isExpanded ? 'Hide' : 'View'}
                            </button>
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              disabled={Boolean(exportingPdf)}
                              onClick={() => handleExportIndividualCustomer(customer)}
                              title={`Download ${customer.name} PDF`}
                            >
                              <Download size={13} /> PDF
                            </button>
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() => handleOpenEdit(customer)}
                              title={`Edit consent or details for ${customer.name}`}
                            >
                              <Pencil size={13} /> Edit
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={() => handleDeleteCustomerPii(customer)}
                              title={`Erase PII for ${customer.name}`}
                            >
                              <Trash2 size={13} /> Delete
                            </button>
                          </div>
                        </td>
                      </tr>

                      {isExpanded ? (
                        <tr>
                          <td colSpan={6} style={{ background: 'var(--bg-primary)', padding: '1rem 1.2rem' }}>
                            <div
                              style={{
                                display: 'flex',
                                flexWrap: 'wrap',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '0.75rem',
                                marginBottom: '0.85rem',
                                paddingBottom: '0.75rem',
                                borderBottom: '1px solid var(--border-default)',
                              }}
                            >
                              <div>
                                <strong style={{ fontFamily: 'var(--font-heading)', fontSize: '1.02rem', color: 'var(--brand-navy)' }}>
                                  {customer.name} — {customer.mobileNumber}
                                </strong>
                                <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                                  First Order: {formatOrderDateTime(customer.firstOrderDate)} • Last Order:{' '}
                                  {formatOrderDateTime(customer.lastOrderDate)} • {customer.totalOrders} Order(s) • Total{' '}
                                  {formatCurrency(customer.totalAmountSpent)}
                                </div>
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', marginTop: '0.4rem' }}>
                                  <span className={`badge ${customer.orderUpdatesConsent !== false ? 'badge-available' : 'badge-silver'}`}>
                                    <ShieldCheck size={11} /> Order Updates: {customer.orderUpdatesConsent !== false ? 'Yes' : 'No'}
                                  </span>
                                  <span className={`badge ${customer.marketingConsent ? 'badge-available' : 'badge-silver'}`}>
                                    Marketing Opt-In: {customer.marketingConsent ? 'Yes' : 'No'}
                                  </span>
                                  {customer.preferences?.dietaryNotes ? (
                                    <span className="badge badge-silver">
                                      Pref: {customer.preferences.dietaryNotes}
                                    </span>
                                  ) : null}
                                </div>
                              </div>
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                disabled={Boolean(exportingPdf)}
                                onClick={() => handleExportIndividualCustomer(customer)}
                              >
                                <Download size={14} />
                                {exportingPdf === `ind:${customer._id}`
                                  ? 'Generating PDF...'
                                  : 'Download Customer History PDF'}
                              </button>
                            </div>

                            {isLoadingCust ? (
                              <div style={{ fontSize: '0.88rem', color: 'var(--text-secondary)', padding: '0.6rem 0' }}>
                                Loading order history...
                              </div>
                            ) : custOrders.length === 0 ? (
                              <div style={{ fontSize: '0.88rem', color: 'var(--text-secondary)', padding: '0.6rem 0' }}>
                                No orders recorded for this customer yet.
                              </div>
                            ) : (
                              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(310px, 1fr))', gap: '0.8rem' }}>
                                {custOrders.map((ord) => (
                                  <div
                                    key={ord._id}
                                    className="card"
                                    style={{
                                      padding: '0.85rem 0.95rem',
                                      display: 'flex',
                                      flexDirection: 'column',
                                      gap: '0.5rem',
                                    }}
                                  >
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                                      <strong style={{ color: 'var(--brand-navy)', fontSize: '0.98rem' }}>
                                        Order {ord.orderCode}
                                      </strong>
                                      <span className="badge badge-navy">
                                        {formatTableNoBadge(ord.tableNumber, ord.orderType)}
                                      </span>
                                    </div>

                                    <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 4 }}>
                                      <span>{formatOrderDateTime(ord.createdAt)}</span>
                                      <strong>Type: {formatOrderType(ord.orderType)}</strong>
                                    </div>

                                    <div style={{ fontSize: '0.84rem', color: 'var(--text-primary)', background: 'var(--bg-primary)', padding: '0.5rem 0.65rem', borderRadius: 'var(--radius-xs)', border: '1px solid var(--border-default)' }}>
                                      {(ord.items || []).map((item, idx) => (
                                        <div key={`${item.productId}-${idx}`} style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                                          <span>{item.productName} × {item.quantity}</span>
                                          <strong>{formatCurrency(item.lineTotal)}</strong>
                                        </div>
                                      ))}
                                    </div>

                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.84rem', flexWrap: 'wrap', gap: 6 }}>
                                      <div>
                                        <span style={{ color: 'var(--text-secondary)' }}>Bill: </span>
                                        <strong style={{ color: 'var(--brand-navy)', fontSize: '0.96rem' }}>
                                          {formatCurrency(ord.totalAmount)}
                                        </strong>
                                        {Number(ord.originalSubtotalAmount || 0) > Number(ord.totalAmount || 0) && (
                                          <span style={{ marginLeft: '0.35rem', color: 'var(--text-muted)', textDecoration: 'line-through', fontSize: '0.78rem' }}>
                                            {formatCurrency(ord.originalSubtotalAmount)}
                                          </span>
                                        )}
                                        {Number(ord.productOfferDiscountAmount || 0) > 0 && (
                                          <span style={{ marginLeft: '0.4rem', color: '#15803d', fontSize: '0.78rem', fontWeight: 600 }}>
                                            Offer -{formatCurrency(ord.productOfferDiscountAmount)}
                                          </span>
                                        )}
                                        {Number(ord.couponDiscountAmount || 0) > 0 && (
                                          <span style={{ marginLeft: '0.4rem', color: '#15803d', fontSize: '0.78rem', fontWeight: 600 }}>
                                            {ord.appliedCoupon?.code || 'COUPON'} -{formatCurrency(ord.couponDiscountAmount)}
                                          </span>
                                        )}
                                      </div>
                                      <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                                        <span className="badge badge-silver">{ord.paymentMethod}</span>
                                        <PaymentStatusBadge status={ord.paymentStatus} />
                                        <OrderStatusBadge status={ord.orderStatus} paymentStatus={ord.paymentStatus} />
                                      </div>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </td>
                        </tr>
                      ) : null}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          {customerPagination?.totalPages > 1 ? (
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '0.75rem 1.15rem',
                borderTop: '1px solid var(--border-default)',
                fontSize: '0.82rem',
                color: 'var(--text-secondary)',
              }}
            >
              <span>
                Page {customerPagination.page} of {customerPagination.totalPages} ({customerPagination.total} total)
              </span>
              <div style={{ display: 'flex', gap: '0.45rem' }}>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </button>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  disabled={page >= customerPagination.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </button>
              </div>
            </div>
          ) : null}
        </div>
      )}

      {editingCustomer ? (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem',
            zIndex: 1200,
          }}
        >
          <form
            onSubmit={handleSaveCustomerEdit}
            className="card"
            style={{ width: '100%', maxWidth: 460, padding: '1.35rem', display: 'grid', gap: '0.9rem' }}
          >
            <h3 style={{ margin: 0, fontFamily: 'var(--font-heading)', color: 'var(--brand-navy)' }}>
              Edit Customer Details &amp; Consent
            </h3>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
              Mobile Number: <strong>{editingCustomer.mobileNumber}</strong> (unique identifier)
            </div>
            <div>
              <label htmlFor="edit-cust-name" className="form-label">Customer Name</label>
              <input
                id="edit-cust-name"
                type="text"
                className="input-field"
                value={editForm.name}
                onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))}
                required
              />
            </div>
            <div>
              <label htmlFor="edit-cust-notes" className="form-label">Dietary / Preference Notes</label>
              <input
                id="edit-cust-notes"
                type="text"
                className="input-field"
                placeholder="e.g. Less spicy, no peanuts"
                value={editForm.dietaryNotes}
                onChange={(e) => setEditForm((f) => ({ ...f, dietaryNotes: e.target.value }))}
              />
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.85rem', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={editForm.orderUpdatesConsent}
                onChange={(e) => setEditForm((f) => ({ ...f, orderUpdatesConsent: e.target.checked }))}
              />
              Consent for Order Status &amp; Billing Receipts
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.85rem', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={editForm.marketingConsent}
                onChange={(e) => setEditForm((f) => ({ ...f, marketingConsent: e.target.checked }))}
              />
              Promotional / Marketing Offers Opt-In
            </label>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '0.4rem' }}>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => setEditingCustomer(null)}
                disabled={savingEdit}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-primary btn-sm" disabled={savingEdit}>
                {savingEdit ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
