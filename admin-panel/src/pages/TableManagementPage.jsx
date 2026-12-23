import React, { useEffect, useState } from 'react';
import {
  Users,
  Receipt,
  X,
  CheckCircle2,
  AlertTriangle,
  UserCheck,
  Clock,
  RefreshCw,
  UserMinus,
  Plus,
  Edit3,
  Trash2,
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
import { OrderStatusBadge, PaymentStatusBadge } from '../components/StatusBadges';
import { useAdmin } from '../context/AdminContext';

function formatElapsedHMS(isoDate, nowMs) {
  if (!isoDate) return '—';
  const start = Date.parse(isoDate);
  if (!Number.isFinite(start)) return '—';
  const totalSec = Math.max(0, Math.floor((nowMs - start) / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  return [hrs, mins, secs].map((n) => String(n).padStart(2, '0')).join(':');
}

function LiveSessionTimer({ startedAt }) {
  const [tickMs, setTickMs] = useState(() => Date.now());
  useEffect(() => {
    if (!startedAt) return undefined;
    setTickMs(Date.now());
    const id = window.setInterval(() => setTickMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [startedAt]);

  if (!startedAt) return null;
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
        fontWeight: 700,
        fontVariantNumeric: 'tabular-nums',
        color: 'var(--brand-navy)',
      }}
    >
      <Clock size={12} /> {formatElapsedHMS(startedAt, tickMs)}
    </span>
  );
}

export default function TableManagementPage() {
  const {
    tables,
    tableMonitoring,
    loadTableMonitoring,
    createTable,
    updateTable,
    deleteTable,
    assignTableWaiter,
    closeTableSession,
    settleReleasedSession,
    updateTableSeats,
    createTableBillGroup,
    moveTableSeat,
    payTableBillGroup,
    updateOrderStatus,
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

  // Dynamic Table CRUD modal states
  const [tableModalMode, setTableModalMode] = useState(''); // '' | 'create' | 'edit'
  const [editingTableTarget, setEditingTableTarget] = useState(null);
  const [tableForm, setTableForm] = useState({
    tableNumber: '',
    tableName: '',
    seatCount: 4,
    description: '',
    isActive: true,
  });
  const [savingTableForm, setSavingTableForm] = useState(false);
  const [deleteTargetTable, setDeleteTargetTable] = useState(null);
  const [deletingTable, setDeletingTable] = useState(false);

  const openCreateTableModal = () => {
    const usedNums = new Set(monitoringList.map((t) => Number(t.tableNumber)));
    let nextNum = 1;
    while (usedNums.has(nextNum)) nextNum += 1;
    setEditingTableTarget(null);
    setTableForm({
      tableNumber: String(nextNum),
      tableName: '',
      seatCount: 4,
      description: '',
      isActive: true,
    });
    setTableModalMode('create');
  };

  const openEditTableModal = (table, e) => {
    if (e) e.stopPropagation();
    setEditingTableTarget(table);
    setTableForm({
      tableNumber: String(table.tableNumber),
      tableName: table.tableName || '',
      seatCount: Number(table.seatCount || table.capacity || 4),
      description: table.description || '',
      isActive: table.isActive !== false,
    });
    setTableModalMode('edit');
  };

  const handleSaveTableForm = async (e) => {
    e.preventDefault();
    const num = Number(tableForm.tableNumber);
    const seats = Number(tableForm.seatCount);
    if (!Number.isInteger(num) || num < 1 || num > 999) {
      showToast('Table number must be a whole number (1–999).', 'error');
      return;
    }
    if (!Number.isInteger(seats) || seats < 1 || seats > 20) {
      showToast('Seat count must be between 1 and 20.', 'error');
      return;
    }
    setSavingTableForm(true);
    try {
      const payload = {
        tableNumber: num,
        tableName: tableForm.tableName.trim(),
        seatCount: seats,
        description: tableForm.description.trim(),
        isActive: Boolean(tableForm.isActive),
      };
      if (tableModalMode === 'create') {
        await createTable(payload);
      } else if (editingTableTarget) {
        await updateTable(editingTableTarget._id || editingTableTarget.tableNumber, payload);
      }
      setTableModalMode('');
      setEditingTableTarget(null);
    } catch (err) {
      showToast(err.message || 'Failed to save table.', 'error');
    } finally {
      setSavingTableForm(false);
    }
  };

  const handleConfirmDeleteTable = async () => {
    if (!deleteTargetTable) return;
    setDeletingTable(true);
    try {
      await deleteTable(deleteTargetTable._id || deleteTargetTable.tableNumber);
      if (selectedNum === deleteTargetTable.tableNumber) {
        setSelectedNum(null);
      }
      setDeleteTargetTable(null);
    } catch (err) {
      showToast(err.message || 'Failed to delete table.', 'error');
    } finally {
      setDeletingTable(false);
    }
  };

  useEffect(() => {
    loadTableMonitoring().catch(() => {});
  }, [loadTableMonitoring]);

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
            Real-time view of active table sessions, Waiter assignments, server-backed elapsed timers,
            bill groups, kitchen progress, and billing release across your configured restaurant tables.
          </div>
        </div>
        <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <span className="badge badge-available">Available</span>
          <span className="badge badge-gold">Waiter Assigned</span>
          <span className="badge badge-burgundy">Order / Bill Active</span>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={openCreateTableModal}
          >
            <Plus size={14} /> Add Table
          </button>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => loadTableMonitoring().catch(() => {})}
          >
            <RefreshCw size={14} /> Sync Now
          </button>
        </div>
      </div>

      {monitoringList.length === 0 ? (
        <div
          className="card"
          style={{
            padding: '2.2rem 1.5rem',
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '0.75rem',
          }}
        >
          <strong style={{ fontSize: '1.05rem', color: 'var(--color-burgundy-dark)' }}>
            No Dining Tables Configured Yet
          </strong>
          <div style={{ fontSize: '0.86rem', color: 'var(--color-muted)', maxWidth: 440 }}>
            Add your actual restaurant tables and seat counts. Active tables will sync automatically
            to the Waiter APK.
          </div>
          <button type="button" className="btn btn-primary" onClick={openCreateTableModal}>
            <Plus size={15} /> Add Your First Table
          </button>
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
          const isOccupied =
            table.currentStatus !== 'AVAILABLE' ||
            Boolean(table.currentSession) ||
            (table.activeOrders?.length || 0) > 0;
          const sessionStartedAt = isOccupied
            ? table.currentSession?.startedAt ||
              table.currentSession?.openedAt ||
              table.sessionStartedAt ||
              table.engagedAt ||
              null
            : null;
          const orderCodes = (table.activeOrders || []).map((o) => o.orderCode).filter(Boolean);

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
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                <div>
                  <h2
                    style={{
                      margin: 0,
                      fontFamily: 'var(--font-display)',
                      fontSize: '1.32rem',
                      color: 'var(--color-burgundy-dark)',
                    }}
                  >
                    {table.tableName ? `${table.tableName} (#${table.tableNumber})` : formatTableLabel(table.tableNumber)}
                  </h2>
                  <div
                    style={{
                      fontSize: '0.8rem',
                      color: 'var(--color-muted)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      flexWrap: 'wrap',
                    }}
                  >
                    <Users size={13} /> {table.capacity} Seats
                    {table.isActive === false ? (
                      <span className="badge badge-unavailable" style={{ marginLeft: 4 }}>Inactive</span>
                    ) : null}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    title="Edit Table"
                    onClick={(e) => openEditTableModal(table, e)}
                    style={{ padding: '4px 7px' }}
                  >
                    <Edit3 size={13} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    title="Delete Table"
                    onClick={(e) => {
                      e.stopPropagation();
                      setDeleteTargetTable(table);
                    }}
                    style={{ padding: '4px 7px' }}
                  >
                    <Trash2 size={13} />
                  </button>
                  <span className={`badge ${engagementBadgeCls(engStatus)}`}>
                    {TABLE_ENGAGEMENT_LABELS[engStatus] || engStatus}
                  </span>
                </div>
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
                  {sessionStartedAt ? <LiveSessionTimer startedAt={sessionStartedAt} /> : null}
                </div>

                {isOccupied && sessionStartedAt ? (
                  <div style={{ fontSize: '0.76rem', color: 'var(--color-muted)' }}>
                    Started: {formatOrderTime(sessionStartedAt)}
                    {table.currentSession?.sessionCode ? ` • Session ${table.currentSession.sessionCode}` : ''}
                  </div>
                ) : (
                  <div style={{ fontSize: '0.76rem', color: 'var(--color-muted)' }}>
                    Status: AVAILABLE • No active session
                  </div>
                )}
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
                    {orderCodes.length > 0 ? ` • ${orderCodes.join(', ')}` : ''}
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
                    {selectedMonitored.currentSession?.startedAt || selectedMonitored.engagedAt
                      ? ` • Session Started ${formatOrderTime(selectedMonitored.currentSession?.startedAt || selectedMonitored.engagedAt)}`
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

              {/* Manual Table Occupancy Toggle (when idle) */}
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
                <div style={{ fontSize: '0.82rem', color: 'var(--color-muted)' }}>
                  <strong style={{ color: 'var(--color-burgundy-dark)', display: 'block' }}>
                    Table Status Control
                  </strong>
                  Session ID:{' '}
                  <code>{selectedMonitored.currentSession?.sessionCode || 'None (Available)'}</code>
                  {selectedMonitored.currentSession?.startedAt ? (
                    <span>
                      {' '}
                      • Running: <LiveSessionTimer startedAt={selectedMonitored.currentSession.startedAt} />
                    </span>
                  ) : null}
                </div>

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

      {/* Add / Edit Table Modal */}
      {tableModalMode ? (
        <div className="modal-backdrop" onClick={() => !savingTableForm && setTableModalMode('')}>
          <div className="modal-card" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <strong>
                {tableModalMode === 'create'
                  ? 'Add Dining Table'
                  : `Edit Table ${editingTableTarget?.tableNumber ?? ''}`}
              </strong>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                disabled={savingTableForm}
                onClick={() => setTableModalMode('')}
              >
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleSaveTableForm} className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              <div>
                <label className="form-label" htmlFor="tbl-num-input">Table Number *</label>
                <input
                  id="tbl-num-input"
                  type="number"
                  min={1}
                  max={999}
                  required
                  className="input-field"
                  value={tableForm.tableNumber}
                  onChange={(e) => setTableForm((f) => ({ ...f, tableNumber: e.target.value }))}
                />
              </div>
              <div>
                <label className="form-label" htmlFor="tbl-name-input">Table Name (Optional)</label>
                <input
                  id="tbl-name-input"
                  type="text"
                  className="input-field"
                  placeholder="e.g. Family Booth 1, Window Table"
                  value={tableForm.tableName}
                  onChange={(e) => setTableForm((f) => ({ ...f, tableName: e.target.value }))}
                />
              </div>
              <div>
                <label className="form-label" htmlFor="tbl-seats-input">Seat Count (1–20) *</label>
                <input
                  id="tbl-seats-input"
                  type="number"
                  min={1}
                  max={20}
                  required
                  className="input-field"
                  value={tableForm.seatCount}
                  onChange={(e) => setTableForm((f) => ({ ...f, seatCount: e.target.value }))}
                />
              </div>
              <div>
                <label className="form-label" htmlFor="tbl-desc-input">Description / Area (Optional)</label>
                <input
                  id="tbl-desc-input"
                  type="text"
                  className="input-field"
                  placeholder="e.g. Ground floor near AC"
                  value={tableForm.description}
                  onChange={(e) => setTableForm((f) => ({ ...f, description: e.target.value }))}
                />
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.88rem', fontWeight: 600 }}>
                <input
                  type="checkbox"
                  checked={Boolean(tableForm.isActive)}
                  onChange={(e) => setTableForm((f) => ({ ...f, isActive: e.target.checked }))}
                />
                Table is Active (visible in Waiter APK)
              </label>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '0.25rem' }}>
                <button
                  type="button"
                  className="btn btn-outline"
                  disabled={savingTableForm}
                  onClick={() => setTableModalMode('')}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={savingTableForm}>
                  {savingTableForm ? 'Saving...' : tableModalMode === 'create' ? 'Create Table' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Delete Table Confirmation Modal */}
      {deleteTargetTable ? (
        <div className="modal-backdrop" onClick={() => !deletingTable && setDeleteTargetTable(null)}>
          <div className="modal-card" style={{ maxWidth: 440 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <strong style={{ color: 'var(--status-unavailable-text)' }}>
                Delete Table {deleteTargetTable.tableNumber}?
              </strong>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                disabled={deletingTable}
                onClick={() => setDeleteTargetTable(null)}
              >
                <X size={16} />
              </button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <p style={{ margin: 0, fontSize: '0.9rem', lineHeight: 1.5 }}>
                This removes <strong>{deleteTargetTable.tableName || `Table ${deleteTargetTable.tableNumber}`}</strong> from active table configurations.
              </p>
              <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--color-muted)' }}>
                Safety rules: Deletion is blocked if the table has an active session, active orders, or unpaid bills. All historical orders and billing records remain preserved.
              </p>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '0.35rem' }}>
                <button
                  type="button"
                  className="btn btn-outline"
                  disabled={deletingTable}
                  onClick={() => setDeleteTargetTable(null)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={deletingTable}
                  onClick={handleConfirmDeleteTable}
                >
                  {deletingTable ? 'Deleting...' : 'Confirm Delete'}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
