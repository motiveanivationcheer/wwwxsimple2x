import React, { useEffect, useState, useCallback } from 'react';
import {
  Briefcase,
  CheckCircle2,
  Clock,
  XCircle,
  AlertCircle,
  ExternalLink,
  Receipt,
  ShieldAlert,
  Play,
  Send,
  X,
  ArrowUpRight,
} from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { CommunityActionStrip } from '../components/CommunityLinks';
import { CloudinaryEvidenceUploader, type CloudinaryUploadedAsset } from '../components/CloudinaryEvidenceUploader';
import { ReceiptModal, type ReceiptData } from '../components/ReceiptModal';
import { useAuth } from '../context/AuthContext';
import type { TaskRecord, TaskSubmissionRecord, TaskPaymentRecord } from '../types';
import { formatBnb, formatFiat, formatNgn, formatReceiptDate } from '../utils/format';

type WorkerTab = 'available' | 'active' | 'pending' | 'completed' | 'rejected' | 'history';

const WorkerInner: React.FC = () => {
  const {
    firebaseUser,
    userProfile,
    publicConfig,
    isAdmin,
    isActivated,
    walletAddress,
    authFetch,
    fetchWalletBalance,
    submitWithdrawal,
    loading,
  } = useAuth();

  const [tab, setTab] = useState<WorkerTab>('available');
  const [availableTasks, setAvailableTasks] = useState<TaskRecord[]>([]);
  const [mySubmissions, setMySubmissions] = useState<TaskSubmissionRecord[]>([]);
  const [myPayments, setMyPayments] = useState<TaskPaymentRecord[]>([]);
  const [fx, setFx] = useState<{ bnbNgn: number; bnbUsd: number; rates: Record<string, number> }>({
    bnbNgn: 950000,
    bnbUsd: 615,
    rates: { NGN: 1, USD: 0.00065 },
  });
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Proof submission modal state
  const [activeTask, setActiveTask] = useState<TaskRecord | null>(null);
  const [proofText, setProofText] = useState('');
  const [proofUrl, setProofUrl] = useState('');
  const [evidenceImageUrl, setEvidenceImageUrl] = useState('');
  const [evidenceViewUrl, setEvidenceViewUrl] = useState('');
  const [evidenceMeta, setEvidenceMeta] = useState<Partial<CloudinaryUploadedAsset> | null>(null);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);

  // Withdrawal modal state
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [withdrawDest, setWithdrawDest] = useState('');
  const [withdrawing, setWithdrawing] = useState(false);

  const loadTasks = useCallback(async () => {
    try {
      const res = await authFetch(`/api/tasks?_=${Date.now()}`, { cache: 'no-store' });
      const data = await res.json().catch(() => null);
      if (data?.success) {
        setAvailableTasks(data.availableTasks || []);
        setMySubmissions(data.mySubmissions || []);
        setMyPayments(data.myTaskPayments || []);
        if (data.liveFx) {
          setFx({
            bnbNgn: Number(data.liveFx.bnbNgn || 950000),
            bnbUsd: Number(data.liveFx.bnbUsd || 615),
            rates: data.liveFx.rates || { NGN: 1 },
          });
        }
      }
    } catch {}
  }, [authFetch]);

  useEffect(() => {
    loadTasks();
  }, [loadTasks]);

  const userCur = userProfile?.currency || 'NGN';
  const ngnToUser = fx.rates[userCur] || 1;
  const toLocalFromNgn = (ngn: number) => formatFiat(ngn * ngnToUser, userCur);
  const toLocalFromBnb = (bnb: number) => formatFiat(bnb * fx.bnbNgn * ngnToUser, userCur);

  const startedSubs = mySubmissions.filter((s) => s.status === 'started');
  const pendingSubs = mySubmissions.filter((s) => s.status === 'pending');
  const completedSubs = mySubmissions.filter((s) => s.status === 'approved');
  const rejectedSubs = mySubmissions.filter((s) => s.status === 'rejected');

  const submissionByTaskId = new Map(mySubmissions.map((s) => [s.task_id, s]));

  const handleStartTask = async (task: TaskRecord) => {
    if (!firebaseUser) {
      window.location.href = '/login';
      return;
    }
    if (!isActivated) {
      window.location.href = '/activate-account';
      return;
    }
    setFeedback(null);
    setBusy(true);
    try {
      const res = await authFetch('/api/tasks/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ taskId: task.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setFeedback({ ok: false, text: data?.error || 'Could not start task.' });
      } else {
        setFeedback({ ok: true, text: `Task "${task.title}" added to your Active Tasks.` });
        setActiveTask(task);
        setProofText('');
        setProofUrl('');
        setEvidenceImageUrl('');
        setEvidenceViewUrl('');
        setEvidenceMeta(null);
        await loadTasks();
      }
    } catch (err: any) {
      setFeedback({ ok: false, text: err?.message || 'Could not start task.' });
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitProof = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTask) return;
    setFeedback(null);
    setBusy(true);
    try {
      const res = await authFetch('/api/tasks/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          taskId: activeTask.id,
          proofText: proofText.trim(),
          proofUrl: proofUrl.trim() || undefined,
          evidenceImageUrl: evidenceImageUrl.trim() || undefined,
          evidencePublicId: evidenceMeta?.publicId || undefined,
          evidenceFormat: evidenceMeta?.format || undefined,
          evidenceBytes: evidenceMeta?.bytes || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setFeedback({ ok: false, text: data?.error || 'Failed to submit proof.' });
      } else {
        setFeedback({
          ok: true,
          text: `Proof submitted for "${activeTask.title}". Payout enters Pending Approval.`,
        });
        setActiveTask(null);
        setEvidenceImageUrl('');
        setEvidenceViewUrl('');
        setEvidenceMeta(null);
        setTab('pending');
        await Promise.all([loadTasks(), fetchWalletBalance()]);
      }
    } catch (err: any) {
      setFeedback({ ok: false, text: err?.message || 'Failed to submit proof.' });
    } finally {
      setBusy(false);
    }
  };

  const handleWithdrawSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const amt = Number(withdrawAmount || 0);
    const dest = (withdrawDest || walletAddress || userProfile?.wallet_address || '').trim();
    if (!Number.isFinite(amt) || amt <= 0) {
      setFeedback({ ok: false, text: 'Enter a valid BNB withdrawal amount.' });
      return;
    }
    if (!dest) {
      setFeedback({ ok: false, text: 'Enter a valid BSC destination wallet address.' });
      return;
    }
    setWithdrawing(true);
    const res = await submitWithdrawal(amt, dest);
    setWithdrawing(false);
    if (!res.success) {
      setFeedback({ ok: false, text: res.error || 'Withdrawal request failed.' });
      return;
    }
    setWithdrawOpen(false);
    setWithdrawAmount('');
    setFeedback({ ok: true, text: 'BNB withdrawal request submitted for admin review and payout.' });
  };

  const availBnb = userProfile?.bnb_balance ?? userProfile?.balance ?? 0;
  const pendingBnb = userProfile?.pending_balance ?? 0;
  const totalEarnedBnb = userProfile?.total_earned ?? 0;
  const isWrongRole = Boolean(firebaseUser && !isAdmin && userProfile?.role === 'employer');

  if (!loading && !firebaseUser) {
    return (
      <div className="max-w-lg mx-auto py-16 text-center space-y-4">
        <h1 className="text-2xl font-bold text-white">Earner Task Dashboard</h1>
        <p className="text-sm text-slate-400">
          Sign in as an Earner to browse funded tasks, upload completion evidence, and withdraw approved earnings.
        </p>
        <div className="flex items-center justify-center gap-3">
          <a
            href="/login"
            className="inline-flex px-6 py-3 rounded-lg bg-[#D4AF37] text-[#070B14] text-sm font-bold hover:bg-[#EAB308]"
          >
            Sign In
          </a>
          <a
            href="/signup?role=earner"
            className="inline-flex px-6 py-3 rounded-lg border border-slate-700 text-white text-sm font-semibold hover:border-slate-500"
          >
            Register as Earner
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-800/80 pb-5">
        <div>
          <p className="text-xs font-mono uppercase tracking-[0.16em] text-[#FDE68A]">Earner Workspace</p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">Earner Dashboard</h1>
          <p className="text-sm text-slate-400 mt-1">
            Browse funded tasks, upload completion evidence, and receive 100% of the displayed worker reward upon approval.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => {
              setWithdrawDest(walletAddress || userProfile?.wallet_address || '');
              setWithdrawOpen(true);
            }}
            className="px-4 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#EAB308] text-xs font-bold text-[#070B14] inline-flex items-center gap-1.5"
          >
            <ArrowUpRight className="w-3.5 h-3.5" />
            <span>Withdraw Earnings</span>
          </button>
          <a
            href="/wallet"
            className="px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-xs font-bold text-white"
          >
            Wallet Ledger
          </a>
        </div>
      </div>

      {isWrongRole && (
        <div className="p-5 rounded-xl border border-amber-500/40 bg-amber-500/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-bold text-white">Signed In as Employer Account</h2>
              <p className="text-xs text-amber-100/90 mt-0.5">
                Employer accounts manage campaigns and review evidence on the Employer Dashboard.
              </p>
            </div>
          </div>
          <a
            href="/employer/dashboard"
            className="px-5 py-2.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold whitespace-nowrap self-start sm:self-auto"
          >
            Go to Employer Dashboard
          </a>
        </div>
      )}

      {firebaseUser && !isActivated && (
        <div className="p-5 rounded-xl border border-amber-500/40 bg-amber-500/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-bold text-white">Earner Account Activation Required</h2>
              <p className="text-xs text-amber-100/90 mt-0.5">
                Complete your NGN 5,000 activation (live converted to {userCur} &amp; BNB) to accept tasks and earn rewards.
              </p>
            </div>
          </div>
          <a
            href="/activate-account"
            className="px-5 py-2.5 rounded-lg bg-[#D4AF37] hover:bg-[#EAB308] text-[#070B14] text-xs font-bold whitespace-nowrap self-start sm:self-auto"
          >
            Activate Account
          </a>
        </div>
      )}

      {/* 4 KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#0D1424] border border-slate-800 rounded-xl p-5 space-y-1">
          <p className="text-xs text-slate-400">Available Balance</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#FDE68A]">{formatBnb(availBnb)}</p>
          <p className="text-xs font-mono tabular-nums text-slate-400">{toLocalFromBnb(availBnb)}</p>
        </div>
        <div className="bg-[#0D1424] border border-slate-800 rounded-xl p-5 space-y-1">
          <p className="text-xs text-slate-400">Pending Approvals</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-amber-300">{formatBnb(pendingBnb)}</p>
          <p className="text-xs font-mono tabular-nums text-slate-400">
            {pendingSubs.length} submitted · {startedSubs.length} accepted
          </p>
        </div>
        <div className="bg-[#0D1424] border border-slate-800 rounded-xl p-5 space-y-1">
          <p className="text-xs text-slate-400">Total Earnings</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-emerald-400">{formatBnb(totalEarnedBnb)}</p>
          <p className="text-xs font-mono tabular-nums text-slate-400">{toLocalFromBnb(totalEarnedBnb)}</p>
        </div>
        <div className="bg-[#0D1424] border border-slate-800 rounded-xl p-5 space-y-1">
          <p className="text-xs text-slate-400">Completed / Rejected Tasks</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#38BDF8]">
            {completedSubs.length} <span className="text-base text-slate-500">/ {rejectedSubs.length}</span>
          </p>
          <p className="text-xs text-slate-400">
            {availableTasks.length} available tasks now
          </p>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center gap-2.5 ${
            feedback.ok
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
              : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
          }`}
        >
          {feedback.ok ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Segmented Tabs */}
      <div className="flex flex-wrap gap-1.5 p-1 bg-[#0D1424] border border-slate-800 rounded-xl">
        {[
          { id: 'available', label: `Available Tasks (${availableTasks.length})` },
          { id: 'active', label: `Accepted Tasks (${startedSubs.length})` },
          { id: 'pending', label: `Pending Approval (${pendingSubs.length})` },
          { id: 'completed', label: `Completed (${completedSubs.length})` },
          { id: 'rejected', label: `Rejected (${rejectedSubs.length})` },
          { id: 'history', label: `Payment History (${myPayments.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as WorkerTab)}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
              tab === t.id ? 'bg-[#D4AF37] text-[#070B14]' : 'text-slate-400 hover:text-white'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* AVAILABLE TASKS */}
      {tab === 'available' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {availableTasks.length === 0 ? (
            <div className="md:col-span-2 lg:col-span-3 bg-[#0D1424] border border-slate-800 rounded-xl p-12 text-center text-sm text-slate-400">
              No active funded tasks available right now. Check back shortly.
            </div>
          ) : (
            availableTasks.map((task) => {
              const existingSub = submissionByTaskId.get(task.id);
              const isOwn = task.creator_id === firebaseUser?.uid;
              const payoutNgn = Number(task.net_worker_reward_ngn ?? task.reward_ngn ?? 0);
              const payoutBnb = Number(task.net_worker_reward_bnb ?? task.reward_bnb ?? 0);
              return (
                <div
                  key={task.id}
                  className="bg-[#0D1424] border border-slate-800 rounded-xl overflow-hidden flex flex-col justify-between"
                >
                  <div>
                    {task.task_image_url && (
                      <img
                        src={task.task_image_url}
                        alt={task.title}
                        className="w-full h-36 object-cover border-b border-slate-800"
                      />
                    )}
                    <div className="p-5 space-y-3">
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span className="font-semibold text-[#38BDF8]">{task.category}</span>
                        <span className="font-mono tabular-nums">
                          {task.completed_workers}/{task.workers_required} slots filled
                        </span>
                      </div>
                      <h3 className="text-base font-bold text-white leading-snug">{task.title}</h3>
                      <p className="text-xs text-slate-300 line-clamp-3 leading-relaxed">{task.description}</p>
                      <div className="p-3 rounded-lg bg-[#070B14] border border-slate-800 space-y-1 text-xs">
                        <div className="flex justify-between font-bold">
                          <span className="text-white">Escrow Payout (100% Net)</span>
                          <span className="font-mono tabular-nums text-[#FDE68A]">
                            {toLocalFromNgn(payoutNgn)} ({formatBnb(payoutBnb, 5)})
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400">
                          Credited in full on approval from pre-funded 70% task escrow.
                        </p>
                      </div>
                    </div>
                  </div>
                  <div className="px-5 pb-5">
                    {isWrongRole ? (
                      <span className="block text-center py-2.5 rounded-lg border border-slate-800 text-xs text-slate-500">
                        Earner Account Required
                      </span>
                    ) : isOwn ? (
                      <span className="block text-center py-2.5 rounded-lg border border-slate-800 text-xs text-slate-500">
                        Your Campaign
                      </span>
                    ) : existingSub ? (
                      existingSub.status === 'started' ? (
                        <button
                          type="button"
                          onClick={() => {
                            setActiveTask(task);
                            setProofText('');
                            setProofUrl('');
                            setEvidenceImageUrl('');
                          }}
                          className="w-full py-2.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold flex items-center justify-center gap-1.5"
                        >
                          <Send className="w-3.5 h-3.5" />
                          Upload Task Evidence
                        </button>
                      ) : (
                        <span className="block text-center py-2.5 rounded-lg border border-slate-800 text-xs font-semibold capitalize text-emerald-400">
                          Status: {existingSub.status}
                        </span>
                      )
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleStartTask(task)}
                        className="w-full py-2.5 rounded-lg bg-[#D4AF37] hover:bg-[#EAB308] disabled:opacity-50 text-[#070B14] text-xs font-bold flex items-center justify-center gap-1.5"
                      >
                        <Play className="w-3.5 h-3.5" />
                        {isActivated ? 'Accept & Start Task' : 'Activate to Start'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* SUBMISSIONS TABS (ACTIVE / PENDING / COMPLETED / REJECTED) */}
      {['active', 'pending', 'completed', 'rejected'].includes(tab) && (
        <div className="bg-[#0D1424] border border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] text-slate-400">
                  <th className="py-3.5 px-4">Task</th>
                  <th className="py-3.5 px-4">Proof / Note</th>
                  <th className="py-3.5 px-4 text-right">Escrow Payout (100% Net)</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {(tab === 'active'
                  ? startedSubs
                  : tab === 'pending'
                  ? pendingSubs
                  : tab === 'completed'
                  ? completedSubs
                  : rejectedSubs
                ).length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-slate-400">
                      No submissions in this category yet.
                    </td>
                  </tr>
                ) : (
                  (tab === 'active'
                    ? startedSubs
                    : tab === 'pending'
                    ? pendingSubs
                    : tab === 'completed'
                    ? completedSubs
                    : rejectedSubs
                  ).map((s) => (
                    <tr key={s.id} className="hover:bg-[#111A2E]/60">
                      <td className="py-3.5 px-4">
                        <p className="font-bold text-white">{s.task_title || s.task_id}</p>
                        <p className="text-[11px] text-slate-400">{s.task_category || 'Task'}</p>
                      </td>
                      <td className="py-3.5 px-4 max-w-xs">
                        <p className="text-slate-300 truncate">{s.proof_text || s.review_note || 'Awaiting proof submission'}</p>
                        {s.evidence_image_url && (
                          <a
                            href={s.evidence_image_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[#38BDF8] hover:underline inline-flex items-center gap-1 mt-0.5"
                          >
                            View Evidence <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                        <p className="font-bold text-[#FDE68A]">{formatBnb(s.net_worker_bnb, 6)}</p>
                        <p className="text-[11px] text-slate-400">
                          {toLocalFromNgn(Number(s.reward_ngn || 0))}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 font-semibold capitalize">
                        <span
                          className={
                            s.status === 'approved'
                              ? 'text-emerald-400'
                              : s.status === 'pending'
                              ? 'text-amber-300'
                              : s.status === 'started'
                              ? 'text-[#38BDF8]'
                              : 'text-rose-400'
                          }
                        >
                          {s.status}
                        </span>
                        {s.review_note && <p className="text-[11px] font-normal text-slate-400">{s.review_note}</p>}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        {s.status === 'started' ? (
                          <button
                            type="button"
                            onClick={() => {
                              const found = availableTasks.find((t) => t.id === s.task_id) || ({
                                id: s.task_id,
                                creator_id: '',
                                title: s.task_title || 'Task',
                                description: '',
                                category: s.task_category || 'Task',
                                instructions: s.task_instructions || 'Follow instructions and submit evidence.',
                                evidence_requirements: s.evidence_requirements || 'Screenshot or link required.',
                                workers_required: 1,
                                completed_workers: 0,
                                reward_ngn: s.reward_ngn,
                                reward_bnb: s.reward_bnb,
                                total_budget_ngn: s.reward_ngn,
                                total_budget_bnb: s.reward_bnb,
                                currency: userCur,
                                status: 'active',
                                created_at: '',
                              } as TaskRecord);
                              setActiveTask(found);
                            }}
                            className="px-3 py-1.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold"
                          >
                            Submit Proof
                          </button>
                        ) : (
                          <span className="text-slate-500">
                            {formatReceiptDate(s.reviewed_at || s.submitted_at || s.started_at)}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* PAYMENT HISTORY & RECEIPTS */}
      {tab === 'history' && (
        <div className="bg-[#0D1424] border border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] text-slate-400">
                  <th className="py-3.5 px-4">Date</th>
                  <th className="py-3.5 px-4">Task &amp; Reference</th>
                  <th className="py-3.5 px-4 text-right">Escrow Release</th>
                  <th className="py-3.5 px-4 text-right">Fee Deducted</th>
                  <th className="py-3.5 px-4 text-right">Net Credited</th>
                  <th className="py-3.5 px-4 text-right">Receipt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {myPayments.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-400">
                      No task payouts credited yet.
                    </td>
                  </tr>
                ) : (
                  myPayments.map((p) => (
                    <tr key={p.id} className="hover:bg-[#111A2E]/60">
                      <td className="py-3.5 px-4 text-slate-400 whitespace-nowrap">
                        {formatReceiptDate(p.created_at)}
                      </td>
                      <td className="py-3.5 px-4">
                        <p className="font-semibold text-white">{p.task_title || p.task_id}</p>
                        <p className="font-mono text-[11px] text-slate-400">{p.reference}</p>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-white">
                        {formatBnb(p.gross_bnb, 6)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-400">
                        {formatBnb(p.commission_bnb, 6)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums font-bold text-[#FDE68A]">
                        {formatBnb(p.net_worker_bnb, 6)}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            setReceipt({
                              id: p.id,
                              reference: p.reference,
                              transaction_type: 'task_earning',
                              gross_amount: p.gross_bnb,
                              platform_fee: p.commission_bnb,
                              net_amount: p.net_worker_bnb,
                              status: p.status,
                              description: `Task Escrow Payout: ${p.task_title || p.task_id}`,
                              created_at: p.created_at,
                            })
                          }
                          className="inline-flex items-center gap-1 text-slate-300 hover:text-white"
                        >
                          <Receipt className="w-3.5 h-3.5" /> View
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Proof Submission Modal */}
      {activeTask && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setActiveTask(null)}
        >
          <div
            className="w-full max-w-lg bg-[#0D1424] border border-slate-800 rounded-xl p-6 space-y-5 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
              <div>
                <h2 className="text-lg font-bold text-white">{activeTask.title}</h2>
                <p className="text-xs text-[#FDE68A] mt-0.5 font-mono tabular-nums">
                  Worker Payout (100% Net): {toLocalFromNgn(Number(activeTask.net_worker_reward_ngn ?? activeTask.reward_ngn ?? 0))} (
                  {formatBnb(Number(activeTask.net_worker_reward_bnb ?? activeTask.reward_bnb ?? 0), 6)})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTask(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 rounded-lg bg-[#070B14] border border-slate-800 space-y-2 text-xs">
              <p className="font-semibold text-white">Task Instructions</p>
              <p className="text-slate-300 whitespace-pre-line">{activeTask.instructions}</p>
              <p className="font-semibold text-[#38BDF8] pt-2">Required Proof / Evidence</p>
              <p className="text-slate-300">{activeTask.evidence_requirements}</p>
            </div>

            <form onSubmit={handleSubmitProof} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-300">
                  Completion Details / Account Username
                </label>
                <textarea
                  rows={3}
                  required
                  value={proofText}
                  onChange={(e) => setProofText(e.target.value)}
                  placeholder="Describe what you completed or paste verification username/notes..."
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#070B14] border border-slate-800 text-xs text-white focus:outline-none focus:border-[#D4AF37]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-300">
                  Proof URL (Optional)
                </label>
                <input
                  type="url"
                  value={proofUrl}
                  onChange={(e) => setProofUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#070B14] border border-slate-800 font-mono text-xs text-white focus:outline-none focus:border-[#D4AF37]"
                />
              </div>

              <CloudinaryEvidenceUploader
                category="task-evidence"
                relatedId={activeTask.id}
                label="Upload Screenshot Evidence (JPG, PNG, WEBP)"
                helperText="Upload from your phone gallery or take a live camera photo. Supports replacing screenshot before submitting."
                currentUrl={evidenceImageUrl}
                currentViewUrl={evidenceViewUrl}
                onUploaded={(asset) => {
                  setEvidenceImageUrl(asset.url);
                  setEvidenceViewUrl(asset.viewUrl);
                  setEvidenceMeta(asset);
                }}
                onClear={() => {
                  setEvidenceImageUrl('');
                  setEvidenceViewUrl('');
                  setEvidenceMeta(null);
                }}
              />

              <button
                type="submit"
                disabled={busy}
                className="w-full py-3 rounded-lg bg-[#D4AF37] hover:bg-[#EAB308] disabled:opacity-60 text-[#070B14] text-sm font-bold flex items-center justify-center gap-2"
              >
                <Send className="w-4 h-4" />
                <span>{busy ? 'Submitting Proof...' : 'Submit Proof for Review'}</span>
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Direct Withdrawal Modal */}
      {withdrawOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setWithdrawOpen(false)}
        >
          <form
            onSubmit={handleWithdrawSubmit}
            className="w-full max-w-md bg-[#0D1424] border border-slate-800 rounded-xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-lg font-bold text-white">Withdraw Earner Balance</h2>
                <p className="text-xs text-slate-400">
                  Available: <span className="font-mono text-[#FDE68A]">{formatBnb(availBnb, 6)}</span> (30% withdrawal fee applies)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setWithdrawOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-300">Amount (BNB)</label>
              <input
                type="number"
                step="0.0001"
                min="0.0001"
                max={availBnb || undefined}
                required
                value={withdrawAmount}
                onChange={(e) => setWithdrawAmount(e.target.value)}
                placeholder="0.01"
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#070B14] border border-slate-800 font-mono text-xs text-white"
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-300">BSC Destination Wallet (0x...)</label>
              <input
                type="text"
                required
                value={withdrawDest}
                onChange={(e) => setWithdrawDest(e.target.value)}
                placeholder="0x..."
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#070B14] border border-slate-800 font-mono text-xs text-white"
              />
            </div>
            <button
              type="submit"
              disabled={withdrawing}
              className="w-full py-3 rounded-lg bg-[#D4AF37] hover:bg-[#EAB308] disabled:opacity-60 text-[#070B14] text-sm font-bold"
            >
              {withdrawing ? 'Submitting Withdrawal...' : 'Submit BNB Withdrawal Request'}
            </button>
          </form>
        </div>
      )}

      <CommunityActionStrip
        title="Earner Community & Support"
        subtitle="Connect with fellow Earners on Telegram and WhatsApp for task guidance, proof tips, and payout updates."
      />

      <ReceiptModal
        receipt={receipt}
        explorerUrl={publicConfig.explorerUrl}
        onClose={() => setReceipt(null)}
      />
    </div>
  );
};

export const WorkerDashboardPage: React.FC = () => (
  <AppShell activePath="/earner/dashboard">
    <WorkerInner />
  </AppShell>
);
