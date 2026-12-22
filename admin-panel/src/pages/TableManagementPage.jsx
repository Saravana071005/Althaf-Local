import React, { useEffect, useState } from 'react';
import {
  Users,
  Receipt,
  ExternalLink,
  X,
  CheckCircle2,
  AlertTriangle,
  UserCheck,
  Clock,
  RefreshCw,
  UserMinus,
} from 'lucide-react';
import {
  TABLE_ENGAGEMENT_LABELS,
  TABLE_ENGAGEMENT_STATUS,
  TABLE_OCCUPANCY,
} from '../../../../shared/constants/tables.js';
import {
  formatCurrency,
  formatOrderTime,
  formatTableLabel,
} from '../../../../shared/utils/formatters.js';
import { buildTableDiningUrl, resolveCustomerDiningBaseUrl } from '../api/client';
import QrCodeDisplay from '../components/QrCodeDisplay';
import { OrderStatusBadge, PaymentStatusBadge } from '../components/StatusBadges';
import { useAdmin } from '../context/AdminContext';

function formatElapsedSince(isoDate, nowMs) {
  if (!isoDate) return '—';
  const start = Date.parse(isoDate);
  if (!Number.isFinite(start)) return '—';
  const totalSec = Math.max(0, Math.floor((nowMs - start) / 1000));
  const mins = Math.floor(totalSec / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return `${hrs}h ${remMins}m`;
}

export default function TableManagementPage() {
  const {
    tables,
    tableMonitoring,
    customerQrCodes,
    loadTableMonitoring,
    assignTableWaiter,
    closeTableSession,
    settleReleasedSession,
    updateTableSeats,
    createTableBillGroup,
    moveTableSeat,
    payTableBillGroup,
    updateOrderStatus,
    settings,
    setTableOccupancy,
    markOrderPaid,
    showToast,
  } = useAdmin();

  const [selectedNum, setSelectedNum] = useState(null);
  const [selectedWaiterId, setSelectedWaiterId] = useState('');
  const [reassigning, setReassigning] = useState(false);
  const [closingSession, setClosingSession] = useState(false);
  const [closePayMethod, setClosePayMethod] = useState('CASH');
  const [settlingSessionId, setSettlingSessionId] = useState('');
  const [settlePayMethodById, setSettlePayMethodById] = useState({});
  const [seatCountDraft, setSeatCountDraft] = useState(4);
  const [savingSeats, setSavingSeats] = useState(false);
  const [newBgSeats, setNewBgSeats] = useState([]);
  const [newBgName, setNewBgName] = useState('');
  const [creatingBg, setCreatingBg] = useState(false);
  const [payMethodByBgId, setPayMethodByBgId] = useState({});
  const [payingBgId, setPayingBgId] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    loadTableMonitoring().catch(() => {});
    const timer = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, [loadTableMonitoring]);

  const {
    baseDiningUrl,
    isValid: hasValidDiningUrl,
    errorMessage: diningUrlError,
  } = resolveCustomerDiningBaseUrl(settings);

  const monitoringList = tableMonitoring?.tables?.length ? tableMonitoring.tables : tables;
  const activeWaiters = (tableMonitoring?.waiters || []).filter((w) => w.isActive !== false);
  const selectedMonitored =
    monitoringList.find((t) => t.tableNumber === selectedNum) || null;
  const selectedBaseTable =
    tables.find((t) => t.tableNumber === selectedNum) || selectedMonitored || null;

  useEffect(() => {
    if (selectedMonitored?.assignedWaiter?._id) {
      setSelectedWaiterId(String(selectedMonitored.assignedWaiter._id));
    } else {
      setSelectedWaiterId('');
    }
    if (selectedMonitored) {
      setSeatCountDraft(Number(selectedMonitored.seatCount || selectedMonitored.capacity || 4));
      setNewBgSeats([]);
      setNewBgName('');
    }
  }, [selectedMonitored]);

  const engagementBadgeCls = (status) => {
    if (status === TABLE_ENGAGEMENT_STATUS.AVAILABLE) return 'badge-available';
    if (
      status === TABLE_ENGAGEMENT_STATUS.WAITER_ASSIGNED ||
      status === TABLE_ENGAGEMENT_STATUS.OCCUPIED
    ) {
      return 'badge-gold';
    }
    if (status === TABLE_ENGAGEMENT_STATUS.PREPARING) return 'badge-silver';
    return 'badge-burgundy';
  };

  const handleAssignWaiter = async () => {
    if (!selectedNum || !selectedWaiterId) {
      showToast('Select a waiter account to assign.', 'warning');
      return;
    }
    setReassigning(true);
    try {
      await assignTableWaiter(selectedNum, {
        waiterUserId: selectedWaiterId,
        action: 'ASSIGN',
      });
    } catch (err) {
      showToast(err.message || 'Failed to assign waiter.', 'error');
    } finally {
      setReassigning(false);
    }
  };

  const handleReleaseWaiter = async () => {
    if (!selectedNum) return;
    setReassigning(true);
    try {
      await assignTableWaiter(selectedNum, { action: 'RELEASE' });
    } catch (err) {
      showToast(err.message || 'Failed to release waiter assignment.', 'error');
    } finally {
      setReassigning(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
      <div
        className="card"
        style={{
          padding: '1rem 1.2rem',
          display: 'flex',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '0.75rem',
          alignItems: 'center',
        }}
      >
        <div>
          <strong style={{ color: 'var(--color-burgundy-dark)' }}>
            Live Table Monitoring &amp; Waiter Assignment Center
          </strong>
          <div style={{ fontSize: '0.84rem', color: 'var(--color-muted)' }}>
            Real-time view of QR-scanned Waiter assignments, engagement durations, active items,
            kitchen progress, and billing release across all 6 tables.
          </div>
        </div>
        <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <span className="badge badge-available">Available</span>
          <span className="badge badge-gold">Waiter Assigned</span>
          <span className="badge badge-burgundy">Order / Bill Active</span>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => loadTableMonitoring().catch(() => {})}
          >
            <RefreshCw size={14} /> Sync Now
          </button>
        </div>
      </div>

      {!hasValidDiningUrl ? (
        <div
          role="alert"
          className="card"
          style={{
            padding: '0.9rem 1.1rem',
            background: 'var(--status-unavailable-bg)',
            borderColor: 'var(--status-unavailable-border)',
            color: 'var(--status-unavailable-text)',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            fontSize: '0.88rem',
            fontWeight: 600,
          }}
        >
          <AlertTriangle size={17} style={{ flexShrink: 0 }} />
          <span>{diningUrlError}</span>
        </div>
      ) : null}

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(310px, 1fr))',
          gap: '1.1rem',
        }}
      >
        {monitoringList.map((table) => {
          const engStatus =
            table.engagementStatus || table.effectiveStatus || TABLE_ENGAGEMENT_STATUS.AVAILABLE;
          const activeProds = table.activeProducts || [];
          const kb = table.kitchenBreakdown || {};

          return (
            <article
              key={table.tableNumber}
              className="card"
              onClick={() => setSelectedNum(table.tableNumber)}
              style={{
                padding: '1.15rem',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.75rem',
                borderTop: `4px solid ${
                  table.assignedWaiter ? 'var(--brand-navy)' : 'var(--border-default)'
                }`,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div>
                  <h2
                    style={{
                      margin: 0,
                      fontFamily: 'var(--font-display)',
                      fontSize: '1.32rem',
                      color: 'var(--color-burgundy-dark)',
                    }}
                  >
                    {formatTableLabel(table.tableNumber)}
                  </h2>
                  <div
                    style={{
                      fontSize: '0.8rem',
                      color: 'var(--color-muted)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                    }}
                  >
                    <Users size={13} /> {table.capacity} Seats
                    {table.publicRefCode ? ` • Ref ${table.publicRefCode}` : ''}
                  </div>
                </div>
                <span className={`badge ${engagementBadgeCls(engStatus)}`}>
                  {TABLE_ENGAGEMENT_LABELS[engStatus] || engStatus}
                </span>
              </div>

              {/* Assigned Waiter & Engagement Time */}
              <div
                style={{
                  background: 'var(--color-ivory)',
                  borderRadius: 'var(--radius-sm)',
                  padding: '0.68rem 0.85rem',
                  fontSize: '0.82rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <UserCheck size={14} />
                    {table.assignedWaiter ? (
                      <strong>
                        {table.assignedWaiter.name} ({table.assignedWaiter.waiterId})
                      </strong>
                    ) : (
                      <span style={{ color: 'var(--color-muted)' }}>No waiter assigned</span>
                    )}
                  </span>
                  {table.engagedAt ? (
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        fontWeight: 700,
                        color: 'var(--brand-navy)',
                      }}
                    >
                      <Clock size={12} /> {formatElapsedSince(table.engagedAt, nowMs)}
                    </span>
                  ) : null}
                </div>

                {table.waiterScannedAt ? (
                  <div style={{ fontSize: '0.76rem', color: 'var(--color-muted)' }}>
                    QR Scanned: {formatOrderTime(table.waiterScannedAt)}
                  </div>
                ) : null}
              </div>

              {/* Active Orders & Products Summary */}
              <div
                style={{
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-sm)',
                  padding: '0.68rem 0.85rem',
                  fontSize: '0.82rem',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                  <span>
                    Active Orders: <strong>{table.activeOrders?.length || table.orderCount || 0}</strong>
                    {table.currentSession?.sessionCode ? ` • ${table.currentSession.sessionCode}` : ''}
                  </span>
                  <strong style={{ color: 'var(--color-burgundy)' }}>
                    {formatCurrency(table.totalActiveAmount || 0)}
                  </strong>
                </div>

                {table.releasedPendingCount > 0 ? (
                  <div style={{ fontSize: '0.74rem', color: '#b91c1c', fontWeight: 700, marginBottom: 4 }}>
                    {table.releasedPendingCount} Released Pending Payment ({formatCurrency(table.releasedPendingAmount || 0)})
                  </div>
                ) : null}

                {table.billGroups?.length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 3, marginTop: 4, marginBottom: 4 }}>
                    {table.billGroups.map((bg) => (
                      <div
                        key={bg._id}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          fontSize: '0.74rem',
                          padding: '2px 6px',
                          borderRadius: 5,
                          background: bg.paymentStatus === 'PAID' ? 'var(--status-available-bg)' : 'var(--color-ivory)',
                        }}
                      >
                        <span>
                          <strong>{bg.groupName}</strong> ({(bg.seatIds || []).join('+')})
                        </span>
                        <span>
                          <strong>{formatCurrency(bg.totalAmount || 0)}</strong>{' '}
                          <span style={{ color: bg.paymentStatus === 'PAID' ? '#047857' : '#b45309', fontWeight: 700 }}>
                            {bg.paymentStatus}
                          </span>
                        </span>
                      </div>
                    ))}
                  </div>
                ) : null}

                {activeProds.length > 0 ? (
                  <div style={{ fontSize: '0.78rem', color: 'var(--color-charcoal-soft)', marginTop: 4 }}>
                    {activeProds
                      .slice(0, 4)
                      .map((p) => `${p.productName} × ${p.quantity}`)
                      .join(' • ')}
                    {activeProds.length > 4 ? ` +${activeProds.length - 4} more` : ''}
                  </div>
                ) : null}

                {(table.orderCount || table.activeOrders?.length) > 0 ? (
                  <div
                    style={{
                      display: 'flex',
                      gap: '0.45rem',
                      flexWrap: 'wrap',
                      marginTop: 6,
                      fontSize: '0.72rem',
                      color: 'var(--color-muted)',
                    }}
                  >
                    {kb.pending ? <span>Pending: {kb.pending}</span> : null}
                    {kb.accepted ? <span>Accepted: {kb.accepted}</span> : null}
                    {kb.preparing ? <span>Preparing: {kb.preparing}</span> : null}
                    {kb.ready ? <span>Ready: {kb.ready}</span> : null}
                    {kb.served ? <span>Served: {kb.served}</span> : null}
                    <span>
                      Bill: <strong>{table.billStatus || 'PENDING'}</strong>
                    </span>
                  </div>
                ) : null}
              </div>

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontSize: '0.8rem',
                  color: 'var(--color-muted)',
                }}
              >
                <span>Click to inspect orders &amp; reassign waiter</span>
                <strong style={{ color: 'var(--color-burgundy)' }}>Manage →</strong>
              </div>
            </article>
          );
        })}
      </div>

      {/* Released Tables — Pending Payment Collection */}
      {tableMonitoring?.releasedPendingSessions?.length ? (
        <section
          className="card"
          style={{
            padding: '1.1rem 1.25rem',
            borderLeft: '4px solid #dc2626',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.8rem',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
            <div>
              <strong style={{ color: '#991b1b', fontSize: '1rem' }}>
                Released Tables With Pending Payment ({tableMonitoring.releasedPendingSessions.length})
              </strong>
              <div style={{ fontSize: '0.82rem', color: 'var(--color-muted)' }}>
                These tables were released with Admin Release Password for new customers. Unpaid bills remain preserved here until Admin collects payment.
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            {tableMonitoring.releasedPendingSessions.map((sess) => {
              const payMethod = settlePayMethodById[sess._id] || 'CASH';
              const isSettling = settlingSessionId === sess._id;
              return (
                <div
                  key={sess._id}
                  style={{
                    padding: '0.9rem 1rem',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--color-ivory)',
                    border: '1px solid #fecaca',
                    display: 'flex',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '0.85rem',
                    alignItems: 'center',
                  }}
                >
                  <div style={{ flex: 1, minWidth: 240 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <strong style={{ color: 'var(--color-burgundy-dark)' }}>
                        {formatTableLabel(sess.tableNumber)} • {sess.sessionCode}
                      </strong>
                      <span className="badge badge-unavailable">RELEASED WITH PENDING PAYMENT</span>
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--color-muted)', marginTop: 3 }}>
                      Released: {formatOrderTime(sess.releasedAt)}
                      {sess.releasedByWaiterId ? ` • By ${sess.releasedByWaiterName || sess.releasedByWaiterId} (${sess.releasedByWaiterId})` : ''}
                      {sess.releaseReason ? ` • Note: ${sess.releaseReason}` : ''}
                    </div>
                    {(sess.orders || []).length > 0 ? (
                      <div style={{ fontSize: '0.8rem', color: 'var(--color-charcoal-soft)', marginTop: 6 }}>
                        {(sess.orders || []).map((ord) => (
                          <div key={ord._id}>
                            <strong>{ord.orderCode}</strong> ({ord.orderStatus}):{' '}
                            {(ord.items || []).map((i) => `${i.productName} × ${i.quantity}`).join(', ')} —{' '}
                            <strong>{formatCurrency(ord.totalAmount)}</strong>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap' }}>
                    <div style={{ textAlign: 'right', marginRight: 6 }}>
                      <div style={{ fontSize: '0.74rem', color: 'var(--color-muted)' }}>Pending Due</div>
                      <strong style={{ fontSize: '1.08rem', color: '#b91c1c' }}>
                        {formatCurrency(sess.pendingAmount || sess.totalAmount)}
                      </strong>
                    </div>
                    <select
                      className="input-field"
                      style={{ width: 'auto', padding: '0.38rem 0.6rem', fontSize: '0.82rem' }}
                      value={payMethod}
                      onChange={(e) =>
                        setSettlePayMethodById((p) => ({ ...p, [sess._id]: e.target.value }))
                      }
                    >
                      <option value="CASH">CASH</option>
                      <option value="UPI">UPI</option>
                    </select>
                    <button
                      type="button"
                      className="btn btn-success btn-sm"
                      disabled={isSettling}
                      onClick={async () => {
                        setSettlingSessionId(sess._id);
                        try {
                          await settleReleasedSession(sess._id, { paymentMethod: payMethod });
                        } catch (err) {
                          showToast(err.message || 'Failed to settle released session.', 'error');
                        } finally {
                          setSettlingSessionId('');
                        }
                      }}
                    >
                      <CheckCircle2 size={14} /> {isSettling ? 'Settling...' : 'Collect Payment & Settle'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* Recent Table / Waiter Audit Activity */}
      {tableMonitoring?.recentEvents?.length ? (
        <section className="card" style={{ padding: '1rem 1.2rem' }}>
          <strong style={{ color: 'var(--color-burgundy-dark)', display: 'block', marginBottom: '0.65rem' }}>
            Recent Floor &amp; QR Scan Activity
          </strong>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', fontSize: '0.8rem' }}>
            {tableMonitoring.recentEvents.slice(0, 8).map((ev) => (
              <div
                key={ev._id || `${ev.action}-${ev.createdAt}`}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '0.4rem',
                  padding: '0.42rem 0.68rem',
                  borderRadius: 'var(--radius-xs)',
                  background: 'var(--bg-primary)',
                  border: '1px solid var(--border-default)',
                }}
              >
                <span>
                  <strong>{ev.action}</strong> ({ev.actorAdminId}) • {ev.summary}
                </span>
                <span style={{ color: 'var(--color-muted)' }}>
                  {formatOrderTime(ev.createdAt)}
                </span>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {selectedMonitored ? (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card modal-card--lg">
            <div className="modal-header">
              <div className="modal-title-row">
                <span className="modal-icon-circle">
                  <Receipt size={18} />
                </span>
                <div>
                  <h3 className="modal-title">
                    {formatTableLabel(selectedMonitored.tableNumber)} Monitoring &amp; Controls
                  </h3>
                  <div style={{ fontSize: '0.8rem', color: 'var(--color-muted)' }}>
                    Capacity: {selectedMonitored.capacity} Members • State:{' '}
                    {TABLE_ENGAGEMENT_LABELS[selectedMonitored.engagementStatus] ||
                      selectedMonitored.engagementStatus}
                  </div>
                </div>
              </div>
              <button type="button" className="modal-close-btn" onClick={() => setSelectedNum(null)}>
                <X size={18} />
              </button>
            </div>

            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
              {/* Admin Waiter Reassignment & Release Panel */}
              <div
                style={{
                  padding: '0.95rem',
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--color-ivory)',
                  border: '1px solid var(--color-border)',
                  display: 'flex',
                  flexWrap: 'wrap',
                  justifyContent: 'space-between',
                  alignItems: 'flex-end',
                  gap: '0.85rem',
                }}
              >
                <div style={{ flex: 1, minWidth: 220 }}>
                  <div style={{ fontWeight: 700, color: 'var(--color-burgundy-dark)', marginBottom: 4 }}>
                    Waiter Assignment Override
                  </div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--color-muted)', marginBottom: 6 }}>
                    Current:{' '}
                    <strong>
                      {selectedMonitored.assignedWaiter
                        ? `${selectedMonitored.assignedWaiter.name} (${selectedMonitored.assignedWaiter.waiterId})`
                        : 'Unassigned'}
                    </strong>
                    {selectedMonitored.waiterScannedAt
                      ? ` • Scanned ${formatOrderTime(selectedMonitored.waiterScannedAt)}`
                      : ''}
                  </div>
                  <select
                    className="input-field"
                    value={selectedWaiterId}
                    onChange={(e) => setSelectedWaiterId(e.target.value)}
                  >
                    <option value="">-- Select Waiter Account --</option>
                    {activeWaiters.map((w) => (
                      <option key={w._id} value={w._id}>
                        {w.name} ({w.waiterId})
                      </option>
                    ))}
                  </select>
                </div>

                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={reassigning || !selectedWaiterId}
                    onClick={handleAssignWaiter}
                  >
                    <UserCheck size={14} /> {reassigning ? 'Updating...' : 'Assign / Reassign'}
                  </button>
                  {selectedMonitored.assignedWaiter ? (
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      disabled={reassigning}
                      onClick={handleReleaseWaiter}
                    >
                      <UserMinus size={14} /> Release Waiter
                    </button>
                  ) : null}
                </div>
              </div>

              {/* Customer QR Info + Manual Status */}
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '1rem',
                  padding: '0.95rem',
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--color-ivory)',
                  border: '1px solid var(--color-border)',
                }}
              >
                {(() => {
                  const custQr = (customerQrCodes || []).find(
                    (c) => Number(c.tableNumber) === Number(selectedMonitored.tableNumber)
                  );
                  const custStatus = custQr?.status || selectedMonitored.customerQrStatus || 'ACTIVE';
                  const custActive = custStatus === 'ACTIVE';
                  const custUrl = hasValidDiningUrl
                    ? custQr?.qrValue || buildTableDiningUrl(baseDiningUrl, selectedMonitored.tableNumber)
                    : '';

                  return (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.9rem' }}>
                      {custActive ? (
                        <QrCodeDisplay
                          value={custUrl}
                          size={84}
                          alt={`${formatTableLabel(selectedMonitored.tableNumber)} QR`}
                          requirePublicUrl
                        />
                      ) : (
                        <div
                          style={{
                            width: 84,
                            height: 84,
                            borderRadius: 10,
                            border: '1px dashed var(--status-unavailable-border)',
                            background: 'var(--status-unavailable-bg)',
                            color: 'var(--status-unavailable-text)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            textAlign: 'center',
                            fontSize: '0.72rem',
                            fontWeight: 700,
                            padding: 6,
                          }}
                        >
                          {custStatus === 'DISABLED' ? 'Disabled' : custStatus === 'REVOKED' ? 'Revoked' : 'Not Generated'}
                        </div>
                      )}
                      <div>
                        <div style={{ fontWeight: 700, color: 'var(--color-burgundy-dark)' }}>
                          Customer Dining QR URL (Dining Ordering){' '}
                          <span className={`badge ${custActive ? 'badge-available' : custStatus === 'DISABLED' ? 'badge-limited' : 'badge-unavailable'}`} style={{ marginLeft: 4 }}>
                            {custActive ? 'Active' : custStatus === 'DISABLED' ? 'Disabled' : custStatus === 'REVOKED' ? 'Revoked' : 'Not Generated'}
                          </span>
                        </div>
                        {hasValidDiningUrl && custActive ? (
                          <>
                            <code style={{ fontSize: '0.78rem', color: 'var(--color-burgundy)', wordBreak: 'break-all' }}>
                              {custUrl}
                            </code>
                            <div style={{ marginTop: 6 }}>
                              <a
                                href={custUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="btn btn-outline btn-sm"
                              >
                                Open Dining Menu <ExternalLink size={13} />
                              </a>
                            </div>
                          </>
                        ) : !hasValidDiningUrl ? (
                          <div style={{ fontSize: '0.8rem', color: 'var(--status-unavailable-text)', marginTop: 4 }}>
                            Set <code>VITE_ORDERING_APP_URL</code> to enable production Customer QR links.
                          </div>
                        ) : (
                          <div style={{ fontSize: '0.8rem', color: 'var(--color-muted)', marginTop: 4 }}>
                            Manage or reactivate this table&apos;s Customer QR in QR Management.
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}

                <div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--color-muted)', marginBottom: 4 }}>
                    Manual Status (when idle)
                  </div>
                  <div style={{ display: 'flex', gap: '0.45rem' }}>
                    <button
                      type="button"
                      className={`btn btn-sm ${
                        selectedMonitored.occupancyStatus === TABLE_OCCUPANCY.AVAILABLE
                          ? 'btn-success'
                          : 'btn-outline'
                      }`}
                      disabled={(selectedMonitored.activeOrders?.length || 0) > 0}
                      onClick={() =>
                        setTableOccupancy(selectedMonitored.tableNumber, TABLE_OCCUPANCY.AVAILABLE)
                      }
                    >
                      Available
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm ${
                        selectedMonitored.occupancyStatus === TABLE_OCCUPANCY.OCCUPIED
                          ? 'btn-gold'
                          : 'btn-outline'
                      }`}
                      disabled={(selectedMonitored.activeOrders?.length || 0) > 0}
                      onClick={() =>
                        setTableOccupancy(selectedMonitored.tableNumber, TABLE_OCCUPANCY.OCCUPIED)
                      }
                    >
                      Occupied
                    </button>
                  </div>
                </div>
              </div>

              {/* Configurable Seats & Individual / Shared Bill Groups Management */}
              <div
                style={{
                  padding: '0.95rem',
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--color-ivory)',
                  border: '1px solid var(--color-border)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.75rem',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.6rem' }}>
                  <div>
                    <strong style={{ color: 'var(--color-burgundy-dark)' }}>
                      Seats &amp; Multi-Customer Bill Groups ({selectedMonitored.seatCount || selectedMonitored.capacity} Seats)
                    </strong>
                    <div style={{ fontSize: '0.78rem', color: 'var(--color-muted)' }}>
                      Assign seats to separate or shared bills. Collect each Bill Group independently without closing the rest of the table.
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                    <input
                      type="number"
                      min={1}
                      max={12}
                      className="input-field"
                      style={{ width: 68, padding: '0.32rem 0.5rem', fontSize: '0.82rem' }}
                      value={seatCountDraft}
                      onChange={(e) => setSeatCountDraft(e.target.value)}
                    />
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      disabled={savingSeats}
                      onClick={async () => {
                        setSavingSeats(true);
                        try {
                          await updateTableSeats(selectedMonitored.tableNumber, Number(seatCountDraft));
                        } catch (err) {
                          showToast(err.message || 'Failed to update seat count.', 'error');
                        } finally {
                          setSavingSeats(false);
                        }
                      }}
                    >
                      {savingSeats ? 'Saving...' : 'Update Seats'}
                    </button>
                  </div>
                </div>

                {/* Visual Seat Map */}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
                  {(selectedMonitored.seats || []).map((seat) => {
                    const isOcc = seat.status === 'OCCUPIED';
                    return (
                      <div
                        key={seat.seatId}
                        style={{
                          padding: '0.4rem 0.65rem',
                          borderRadius: 8,
                          border: `1px solid ${isOcc ? 'var(--brand-navy)' : '#10b981'}`,
                          background: isOcc ? '#eef2ff' : '#ecfdf5',
                          fontSize: '0.78rem',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                        }}
                      >
                        <strong>{seat.label}</strong>
                        <span style={{ color: 'var(--color-muted)' }}>
                          {isOcc ? `• ${seat.groupName}` : '• Free'}
                        </span>
                        {isOcc && (selectedMonitored.billGroups || []).filter((g) => g.paymentStatus !== 'PAID' && g._id !== seat.billGroup).length > 0 ? (
                          <select
                            className="input-field"
                            style={{ width: 'auto', padding: '0.15rem 0.35rem', fontSize: '0.72rem' }}
                            value=""
                            onChange={async (e) => {
                              const toId = e.target.value;
                              if (!toId) return;
                              const tgt = (selectedMonitored.billGroups || []).find((g) => g._id === toId);
                              if (!window.confirm(`Move ${seat.label} from ${seat.groupName} to ${tgt?.groupName}? Existing kitchen orders remain unchanged.`)) {
                                return;
                              }
                              try {
                                await moveTableSeat(selectedMonitored.tableNumber, {
                                  seatId: seat.seatId,
                                  fromBillGroupId: seat.billGroupId,
                                  toBillGroupId: toId,
                                  confirmed: true,
                                });
                              } catch (err) {
                                showToast(err.message || 'Failed to move seat.', 'error');
                              }
                            }}
                          >
                            <option value="">Move →</option>
                            {(selectedMonitored.billGroups || [])
                              .filter((g) => g.paymentStatus !== 'PAID' && g._id !== seat.billGroup)
                              .map((g) => (
                                <option key={g._id} value={g._id}>
                                  {g.groupName}
                                </option>
                              ))}
                          </select>
                        ) : null}
                      </div>
                    );
                  })}
                </div>

                {/* Create New Bill Group */}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center', paddingTop: 4, borderTop: '1px dashed var(--color-border)' }}>
                  <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--color-burgundy-dark)' }}>
                    New Bill Group:
                  </span>
                  {(selectedMonitored.seats || [])
                    .filter((s) => s.status !== 'OCCUPIED')
                    .map((s) => {
                      const checked = newBgSeats.includes(s.seatId);
                      return (
                        <label
                          key={s.seatId}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            fontSize: '0.78rem',
                            cursor: 'pointer',
                            padding: '2px 7px',
                            borderRadius: 6,
                            border: '1px solid var(--color-border)',
                            background: checked ? 'var(--brand-navy)' : '#fff',
                            color: checked ? '#fff' : 'inherit',
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setNewBgSeats((prev) =>
                                prev.includes(s.seatId) ? prev.filter((x) => x !== s.seatId) : [...prev, s.seatId]
                              )
                            }
                            style={{ display: 'none' }}
                          />
                          {s.label}
                        </label>
                      );
                    })}
                  <input
                    className="input-field"
                    style={{ width: 150, padding: '0.32rem 0.55rem', fontSize: '0.8rem' }}
                    placeholder="Label (auto: Bill A/B)"
                    value={newBgName}
                    onChange={(e) => setNewBgName(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={creatingBg || newBgSeats.length === 0}
                    onClick={async () => {
                      setCreatingBg(true);
                      try {
                        await createTableBillGroup(selectedMonitored.tableNumber, {
                          seatIds: newBgSeats,
                          groupName: newBgName,
                        });
                        setNewBgSeats([]);
                        setNewBgName('');
                      } catch (err) {
                        showToast(err.message || 'Failed to create bill group.', 'error');
                      } finally {
                        setCreatingBg(false);
                      }
                    }}
                  >
                    {creatingBg ? 'Creating...' : '+ Create Bill Group'}
                  </button>
                </div>
              </div>

              {/* Active Table Session Control & Normal Close */}
              {selectedMonitored.currentSession || (selectedMonitored.activeOrders?.length || 0) > 0 || selectedMonitored.assignedWaiter ? (
                <div
                  style={{
                    padding: '0.95rem',
                    borderRadius: 'var(--radius-md)',
                    background: 'var(--color-surface-elevated)',
                    border: '1px solid var(--brand-navy)',
                    display: 'flex',
                    flexWrap: 'wrap',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '0.85rem',
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, color: 'var(--color-burgundy-dark)' }}>
                      {selectedMonitored.currentSession
                        ? `Active Session: ${selectedMonitored.currentSession.sessionCode} (#${selectedMonitored.currentSession.sessionNumber})`
                        : `Active Table Session`}
                    </div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--color-muted)', marginTop: 2 }}>
                      {selectedMonitored.currentSession?.openedAt
                        ? `Started: ${formatOrderTime(selectedMonitored.currentSession.openedAt)} • `
                        : ''}
                      Status: <strong>{selectedMonitored.currentStatus || 'OCCUPIED'}</strong> • Pending Due:{' '}
                      <strong>{formatCurrency(selectedMonitored.pendingPaymentAmount || 0)}</strong>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
                    {selectedMonitored.canCloseNormally === false && Number(selectedMonitored.pendingPaymentAmount || 0) > 0 ? (
                      <>
                        <select
                          className="input-field"
                          style={{ width: 'auto', padding: '0.35rem 0.6rem', fontSize: '0.82rem' }}
                          value={closePayMethod}
                          onChange={(e) => setClosePayMethod(e.target.value)}
                        >
                          <option value="CASH">CASH</option>
                          <option value="UPI">UPI</option>
                        </select>
                        <button
                          type="button"
                          className="btn btn-success btn-sm"
                          disabled={closingSession}
                          onClick={async () => {
                            setClosingSession(true);
                            try {
                              await closeTableSession(selectedMonitored.tableNumber, {
                                collectPayment: true,
                                paymentMethod: closePayMethod,
                              });
                            } catch (err) {
                              showToast(err.message || 'Failed to close table session.', 'error');
                            } finally {
                              setClosingSession(false);
                            }
                          }}
                        >
                          <CheckCircle2 size={14} />{' '}
                          {closingSession ? 'Closing...' : 'Collect Remaining & Close Table'}
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={closingSession}
                        onClick={async () => {
                          setClosingSession(true);
                          try {
                            await closeTableSession(selectedMonitored.tableNumber, {
                              collectPayment: false,
                            });
                          } catch (err) {
                            showToast(err.message || 'Failed to close table session.', 'error');
                          } finally {
                            setClosingSession(false);
                          }
                        }}
                      >
                        <CheckCircle2 size={14} />{' '}
                        {closingSession ? 'Closing...' : 'Close Table Session (Normal Close)'}
                      </button>
                    )}
                  </div>
                </div>
              ) : null}

              {/* Individual Bill Groups Section */}
              {(selectedMonitored.billGroups || []).length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <h4 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: '1.12rem', color: 'var(--color-burgundy-dark)' }}>
                      Individual Customer Bills ({selectedMonitored.billGroups.length})
                    </h4>
                    <strong style={{ color: 'var(--color-burgundy-dark)' }}>
                      Session Total: {formatCurrency(selectedMonitored.currentSession?.totalAmount ?? selectedMonitored.totalActiveAmount)}
                    </strong>
                  </div>

                  {selectedMonitored.billGroups.map((bg) => {
                    const isPaid = bg.paymentStatus === 'PAID' || bg.status === 'PAID' || bg.status === 'CLOSED';
                    const bgPayMethod = payMethodByBgId[bg._id] || 'CASH';
                    const isPaying = payingBgId === bg._id;
                    return (
                      <div
                        key={bg._id}
                        className="card"
                        style={{
                          padding: '0.95rem 1.05rem',
                          borderLeft: `4px solid ${isPaid ? '#10b981' : 'var(--brand-navy)'}`,
                          background: isPaid ? '#f8fafc' : 'var(--color-surface-elevated)',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.6rem', marginBottom: 8 }}>
                          <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                              <strong style={{ fontSize: '1.02rem', color: 'var(--color-burgundy-dark)' }}>
                                {bg.groupName}
                              </strong>
                              <span className={`badge ${isPaid ? 'badge-available' : 'badge-gold'}`}>
                                {isPaid ? 'PAID' : 'PAYMENT PENDING'}
                              </span>
                            </div>
                            <div style={{ fontSize: '0.8rem', color: 'var(--color-muted)', marginTop: 2 }}>
                              {(bg.seatLabels || []).join(', ')} • ID: {bg.billGroupId}
                            </div>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                            <div style={{ textAlign: 'right', marginRight: 4 }}>
                              <div style={{ fontSize: '0.72rem', color: 'var(--color-muted)' }}>Bill Total</div>
                              <strong style={{ fontSize: '1.05rem', color: 'var(--color-burgundy-dark)' }}>
                                {formatCurrency(bg.totalAmount || 0)}
                              </strong>
                            </div>
                            {!isPaid && (bg.orders || []).length > 0 ? (
                              <>
                                <select
                                  className="input-field"
                                  style={{ width: 'auto', padding: '0.32rem 0.55rem', fontSize: '0.8rem' }}
                                  value={bgPayMethod}
                                  onChange={(e) =>
                                    setPayMethodByBgId((p) => ({ ...p, [bg._id]: e.target.value }))
                                  }
                                >
                                  <option value="CASH">CASH</option>
                                  <option value="UPI">UPI</option>
                                </select>
                                <button
                                  type="button"
                                  className="btn btn-success btn-sm"
                                  disabled={isPaying}
                                  onClick={async () => {
                                    setPayingBgId(bg._id);
                                    try {
                                      await payTableBillGroup(selectedMonitored.tableNumber, bg._id, {
                                        paymentMethod: bgPayMethod,
                                      });
                                    } catch (err) {
                                      showToast(err.message || 'Failed to settle bill group.', 'error');
                                    } finally {
                                      setPayingBgId('');
                                    }
                                  }}
                                >
                                  <CheckCircle2 size={14} />{' '}
                                  {isPaying ? 'Settling...' : `Settle ${bg.groupName}`}
                                </button>
                              </>
                            ) : isPaid ? (
                              <span style={{ fontSize: '0.78rem', color: '#047857', fontWeight: 700 }}>
                                Paid ({bg.paymentMethod || 'SETTLED'})
                              </span>
                            ) : null}
                          </div>
                        </div>

                        {(bg.orders || []).length === 0 ? (
                          <div style={{ fontSize: '0.8rem', color: 'var(--color-muted)' }}>
                            No orders placed in {bg.groupName} yet.
                          </div>
                        ) : (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                            {bg.orders.map((ord) => (
                              <div
                                key={ord._id}
                                style={{
                                  padding: '0.55rem 0.75rem',
                                  borderRadius: 8,
                                  background: '#fff',
                                  border: '1px solid var(--color-border)',
                                  fontSize: '0.82rem',
                                }}
                              >
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 3 }}>
                                  <span>
                                    <strong>{ord.orderCode}</strong> • {formatOrderTime(ord.createdAt)}
                                  </span>
                                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                                    <OrderStatusBadge status={ord.orderStatus} paymentStatus={ord.paymentStatus} />
                                    <PaymentStatusBadge status={ord.paymentStatus} />
                                    <strong>{formatCurrency(ord.totalAmount)}</strong>
                                  </div>
                                </div>
                                <div style={{ color: 'var(--color-charcoal-soft)' }}>
                                  {(ord.items || []).map((i) => `${i.productName} × ${i.quantity}`).join(' • ')}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : null}

              {/* Orders */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.7rem' }}>
                  <h4 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: '1.12rem', color: 'var(--color-burgundy-dark)' }}>
                    Grouped Table Orders ({selectedBaseTable?.allOrders?.length || selectedMonitored.activeOrders?.length || 0})
                  </h4>
                  <strong style={{ color: 'var(--color-burgundy-dark)' }}>
                    Active Total: {formatCurrency(selectedMonitored.totalActiveAmount)}
                  </strong>
                </div>

                {(selectedBaseTable?.allOrders || selectedMonitored.activeOrders || []).length === 0 ? (
                  <p style={{ margin: 0, color: 'var(--color-muted)' }}>No orders placed at this table yet.</p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                    {(selectedBaseTable?.allOrders || selectedMonitored.activeOrders || []).map((ord) => (
                      <div
                        key={ord._id}
                        className="card"
                        style={{ padding: '0.85rem 1rem', background: 'var(--color-surface-elevated)' }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                          <div>
                            <strong style={{ color: 'var(--color-burgundy-dark)' }}>{ord.orderCode}</strong>
                            <span style={{ marginLeft: 8, fontSize: '0.8rem', color: 'var(--color-muted)' }}>
                              {formatOrderTime(ord.createdAt)}
                              {ord.assignedWaiterId ? ` • Waiter ${ord.assignedWaiterId}` : ''}
                            </span>
                          </div>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <OrderStatusBadge status={ord.orderStatus} paymentStatus={ord.paymentStatus} />
                            <PaymentStatusBadge status={ord.paymentStatus} />
                          </div>
                        </div>
                        <div style={{ fontSize: '0.86rem', color: 'var(--color-charcoal-soft)' }}>
                          {(ord.items || []).map((i) => `${i.productName} × ${i.quantity}`).join(' • ')}
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 }}>
                          <span>
                            {ord.paymentMethod} • <strong>{formatCurrency(ord.totalAmount)}</strong>
                          </span>
                          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                            {ord.paymentStatus === 'PENDING' && ord.orderStatus !== 'CANCELLED' && ord.orderStatus !== 'REJECTED' ? (
                              <button
                                type="button"
                                className="btn btn-success btn-sm"
                                onClick={() => markOrderPaid(ord._id)}
                              >
                                <CheckCircle2 size={14} /> Mark Paid
                              </button>
                            ) : null}
                            {['NEW', 'PENDING', 'ACCEPTED', 'PREPARING'].includes(ord.orderStatus) ? (
                              <button
                                type="button"
                                className="btn btn-danger btn-sm"
                                onClick={() => {
                                  const reason = window.prompt(
                                    `Enter reason to cancel order ${ord.orderCode}:`,
                                    'Cancelled by Admin'
                                  );
                                  if (reason && reason.trim()) {
                                    updateOrderStatus(ord._id, 'CANCELLED', reason.trim());
                                  }
                                }}
                              >
                                Cancel Order
                              </button>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
