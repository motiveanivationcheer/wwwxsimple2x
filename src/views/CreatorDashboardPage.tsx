import React, { useEffect, useState, useCallback } from 'react';
import {
  PlusCircle,
  Wallet,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Upload,
  ExternalLink,
  ShieldAlert,
  Receipt,
  X,
  Eye,
} from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { CommunityActionStrip } from '../components/CommunityLinks';
import { ReceiptModal, type ReceiptData } from '../components/ReceiptModal';
import { useAuth } from '../context/AuthContext';
import type { TaskRecord, TaskSubmissionRecord, TaskPaymentRecord } from '../types';
import { formatBnb, formatFiat, formatNgn, formatReceiptDate } from '../utils/format';
import { sendBnbTransfer, waitForTransactionConfirmation } from '../utils/web3Wallet';

type CampaignTab = 'reviews' | 'active' | 'completed' | 'spending';

const CreatorInner: React.FC = () => {
  const {
    firebaseUser,
    userProfile,
    publicConfig,
    isAdmin,
    isActivated,
    walletAddress,
    connectWallet,
    authFetch,
    fetchWalletBalance,
    loading,
  } = useAuth();

  const [campaignTab, setCampaignTab] = useState<CampaignTab>('reviews');
  const [myTasks, setMyTasks] = useState<TaskRecord[]>([]);
  const [reviewQueue, setReviewQueue] = useState<TaskSubmissionRecord[]>([]);
  const [spendingHistory, setSpendingHistory] = useState<TaskPaymentRecord[]>([]);
  const [fx, setFx] = useState<{ bnbNgn: number; bnbUsd: number; rates: Record<string, number> }>({
    bnbNgn: 950000,
    bnbUsd: 615,
    rates: { NGN: 1, USD: 0.00065 },
  });

  // Task Creation Form
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Social & Engagement');
  const [description, setDescription] = useState('');
  const [instructions, setInstructions] = useState('');
  const [evidenceReq, setEvidenceReq] = useState('Upload clear screenshot showing completed action and username.');
  const [workersRequired, setWorkersRequired] = useState('10');
  const [rewardNgn, setRewardNgn] = useState('500');
  const [deadline, setDeadline] = useState('');
  const [taskImageUrl, setTaskImageUrl] = useState('');
  const [fundingMethod, setFundingMethod] = useState<'wallet_balance' | 'bnb_onchain'>('wallet_balance');
  const [uploadingImg, setUploadingImg] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [busySubId, setBusySubId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const [rejectTarget, setRejectTarget] = useState<TaskSubmissionRecord | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [previewEvidenceUrl, setPreviewEvidenceUrl] = useState<string | null>(null);

  const loadCreatorData = useCallback(async () => {
    try {
      const res = await authFetch(`/api/tasks?_=${Date.now()}`, { cache: 'no-store' });
      const data = await res.json().catch(() => null);
      if (data?.success) {
        setMyTasks(data.myCreatedTasks || []);
        setReviewQueue(data.creatorReviewQueue || []);
        setSpendingHistory(data.myTaskPayments || []);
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
    loadCreatorData();
  }, [loadCreatorData]);

  const userCur = userProfile?.currency || 'NGN';
  const ngnToUser = fx.rates[userCur] || 1;
  const workersNum = Math.max(0, Math.floor(Number(workersRequired) || 0));
  const rewardNgnNum = Math.max(0, Number(rewardNgn) || 0);
  const totalBudgetNgn = workersNum * rewardNgnNum;
  const commissionNgn = Math.round(totalBudgetNgn * 0.3 * 100) / 100;
  const escrowNgn = Math.round((totalBudgetNgn - commissionNgn) * 100) / 100;
  const netWorkerNgn = workersNum > 0 ? Math.round((escrowNgn / workersNum) * 100) / 100 : 0;
  const totalBudgetLocal = totalBudgetNgn * ngnToUser;
  const rewardBnb = fx.bnbNgn > 0 ? Math.round((rewardNgnNum / fx.bnbNgn) * 1e8) / 1e8 : 0;
  const totalBudgetBnb = Math.round(rewardBnb * workersNum * 1e8) / 1e8;
  const commissionBnb = Math.round(totalBudgetBnb * 0.3 * 1e8) / 1e8;
  const escrowBnb = Math.round((totalBudgetBnb - commissionBnb) * 1e8) / 1e8;

  const availBnb = userProfile?.bnb_balance ?? userProfile?.balance ?? 0;
  const lockedBnb = userProfile?.locked_budget_balance ?? 0;
  const pendingReviews = reviewQueue.filter((s) => s.status === 'pending');
  const activeCampaigns = myTasks.filter((t) => t.status === 'active');
  const completedCampaigns = myTasks.filter((t) => t.status === 'completed');
  const isWrongRole = Boolean(firebaseUser && !isAdmin && userProfile?.role !== 'employer');

  const handleUploadBanner = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImg(true);
    setFeedback(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('category', 'campaign-images');
      const res = await authFetch('/api/image/upload', { method: 'POST', body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success || !data?.url) {
        setFeedback({ ok: false, text: data?.error || 'Task banner upload failed.' });
      } else {
        setTaskImageUrl(data.url);
      }
    } catch (err: any) {
      setFeedback({ ok: false, text: err?.message || 'Task banner upload failed.' });
    } finally {
      setUploadingImg(false);
    }
  };

  const handlePublishTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) {
      window.location.href = '/login';
      return;
    }
    if (!isActivated) {
      window.location.href = '/activate-account';
      return;
    }

    setFeedback(null);
    if (totalBudgetBnb <= 0) {
      setFeedback({ ok: false, text: 'Enter valid worker count and reward amount.' });
      return;
    }

    if (fundingMethod === 'wallet_balance' && availBnb < totalBudgetBnb) {
      setFeedback({
        ok: false,
        text: `Insufficient platform BNB balance (${formatBnb(availBnb)} available, ${formatBnb(totalBudgetBnb)} needed). Fund your wallet or switch to Connected BNB Wallet payment.`,
      });
      return;
    }

    setSubmitting(true);
    try {
      let txHash: string | undefined;
      if (fundingMethod === 'bnb_onchain') {
        if (!publicConfig.receivingWallet) {
          throw new Error('Treasury BNB wallet is not configured yet.');
        }
        let fromAddr = walletAddress;
        if (!fromAddr) {
          const connectedAddr = await connectWallet('metamask');
          if (!connectedAddr) throw new Error('Connect MetaMask, Trust Wallet, or WalletConnect to fund this task.');
          fromAddr = connectedAddr;
        }
        txHash = await sendBnbTransfer({
          from: fromAddr,
          to: publicConfig.receivingWallet,
          amountBnb: totalBudgetBnb,
        });
        await waitForTransactionConfirmation(txHash);
      }

      const res = await authFetch('/api/tasks/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          category,
          description: description.trim(),
          instructions: instructions.trim(),
          evidenceRequirements: evidenceReq.trim(),
          taskImageUrl: taskImageUrl || undefined,
          workersRequired: workersNum,
          rewardNgn: rewardNgnNum,
          deadline: deadline || undefined,
          fundingMethod,
          txHash,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setFeedback({ ok: false, text: data?.error || 'Could not publish funded task.' });
      } else {
        setFeedback({
          ok: true,
          text: `Task "${title}" funded with ${formatBnb(totalBudgetBnb)} escrow and published live!`,
        });
        if (data.receipt) setReceipt(data.receipt);
        setTitle('');
        setDescription('');
        setInstructions('');
        setTaskImageUrl('');
        await Promise.all([loadCreatorData(), fetchWalletBalance()]);
      }
    } catch (err: any) {
      setFeedback({ ok: false, text: err?.message || 'Task publishing cancelled or failed.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleReviewSubmission = async (
    submissionId: string,
    decision: 'approve' | 'reject',
    explicitReason?: string
  ) => {
    const trimmedReason = String(explicitReason || '').trim();
    if (decision === 'reject' && trimmedReason.length < 3) {
      setFeedback({ ok: false, text: 'Enter a clear rejection reason (minimum 3 characters).' });
      return;
    }

    setFeedback(null);
    setBusySubId(submissionId);
    try {
      const res = await authFetch('/api/tasks/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          submissionId,
          decision,
          reviewNote: decision === 'approve' ? 'Approved by Task Creator' : trimmedReason,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setFeedback({ ok: false, text: data?.error || `Failed to ${decision} submission.` });
      } else {
        setFeedback({
          ok: true,
          text:
            decision === 'approve'
              ? 'Submission approved! Worker received 100% of allocated escrow reward (no double fee).'
              : 'Submission declined with feedback sent to worker.',
        });
        setRejectTarget(null);
        setRejectReason('');
        await Promise.all([loadCreatorData(), fetchWalletBalance()]);
      }
    } catch (err: any) {
      setFeedback({ ok: false, text: err?.message || `Failed to ${decision} submission.` });
    } finally {
      setBusySubId(null);
    }
  };

  if (!loading && !firebaseUser) {
    return (
      <div className="max-w-lg mx-auto py-16 text-center space-y-4">
        <h1 className="text-2xl font-bold text-white">Employer Campaign Dashboard</h1>
        <p className="text-sm text-slate-400">
          Sign in as an Employer to create tasks, fund 70% worker escrow budgets, and review worker evidence.
        </p>
        <div className="flex items-center justify-center gap-3">
          <a
            href="/login"
            className="inline-flex px-6 py-3 rounded-lg bg-[#2563EB] text-white text-sm font-bold hover:bg-[#1D4ED8]"
          >
            Sign In
          </a>
          <a
            href="/signup?role=employer"
            className="inline-flex px-6 py-3 rounded-lg border border-slate-700 text-white text-sm font-semibold hover:border-slate-500"
          >
            Register as Employer
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-800/80 pb-5">
        <div>
          <p className="text-xs font-mono uppercase tracking-[0.16em] text-[#38BDF8]">
            Employer Workspace{userProfile?.business_name ? ` · ${userProfile.business_name}` : ''}
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">Employer Dashboard</h1>
          <p className="text-sm text-slate-400 mt-1">
            Fund campaign budgets once: 30% platform commission settles at funding and 70% enters Worker Escrow with zero double deduction.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <a
            href="/wallet"
            className="px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-xs font-bold text-white"
          >
            Deposit BNB
          </a>
        </div>
      </div>

      {isWrongRole && (
        <div className="p-5 rounded-xl border border-amber-500/40 bg-amber-500/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-bold text-white">Employer Account Required to Publish Tasks</h2>
              <p className="text-xs text-amber-100/90 mt-0.5">
                You are signed in with an Earner account. Visit your Earner Dashboard to complete tasks or register an Employer account.
              </p>
            </div>
          </div>
          <a
            href="/earner/dashboard"
            className="px-5 py-2.5 rounded-lg bg-[#D4AF37] hover:bg-[#EAB308] text-[#070B14] text-xs font-bold whitespace-nowrap self-start sm:self-auto"
          >
            Go to Earner Dashboard
          </a>
        </div>
      )}

      {firebaseUser && !isActivated && (
        <div className="p-5 rounded-xl border border-amber-500/40 bg-amber-500/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-bold text-white">Activate Employer Account Before Posting Tasks</h2>
              <p className="text-xs text-amber-100/90 mt-0.5">
                A one-time NGN 5,000 activation (live converted to {userCur} / BNB) unlocks funded campaigns.
              </p>
            </div>
          </div>
          <a
            href="/activate-account"
            className="px-5 py-2.5 rounded-lg bg-[#D4AF37] hover:bg-[#EAB308] text-[#070B14] text-xs font-bold whitespace-nowrap self-start sm:self-auto"
          >
            Activate Now
          </a>
        </div>
      )}

      {/* 4 KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#0D1424] border border-slate-800 rounded-xl p-5 space-y-1">
          <p className="text-xs text-slate-400">Available Wallet Balance</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#FDE68A]">{formatBnb(availBnb)}</p>
          <p className="text-xs font-mono tabular-nums text-slate-400">
            {formatFiat(availBnb * fx.bnbNgn * ngnToUser, userCur)}
          </p>
        </div>
        <div className="bg-[#0D1424] border border-slate-800 rounded-xl p-5 space-y-1">
          <p className="text-xs text-slate-400">Locked Task Escrow</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#38BDF8]">{formatBnb(lockedBnb)}</p>
          <p className="text-xs text-slate-400">Reserved for worker payouts</p>
        </div>
        <div className="bg-[#0D1424] border border-slate-800 rounded-xl p-5 space-y-1">
          <p className="text-xs text-slate-400">Active / Completed Campaigns</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-white">
            {activeCampaigns.length} <span className="text-base text-slate-500">/ {completedCampaigns.length}</span>
          </p>
          <p className="text-xs text-slate-400">{myTasks.length} total campaigns</p>
        </div>
        <div className="bg-[#0D1424] border border-slate-800 rounded-xl p-5 space-y-1">
          <p className="text-xs text-slate-400">Pending Worker Reviews</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-amber-300">{pendingReviews.length}</p>
          <p className="text-xs text-slate-400">Approve evidence to release 100% slot</p>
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Create & Fund Task Form */}
        <form
          onSubmit={handlePublishTask}
          className="lg:col-span-5 bg-[#0D1424] border border-slate-800 rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center gap-2.5">
            <PlusCircle className="w-5 h-5 text-[#FDE68A]" />
            <h2 className="text-lg font-bold text-white">Create &amp; Fund Task</h2>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-300">Task Title</label>
            <input
              type="text"
              required
              minLength={4}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Follow and Repost Product Launch Announcement"
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#070B14] border border-slate-800 text-xs text-white focus:outline-none focus:border-[#D4AF37]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-300">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg bg-[#070B14] border border-slate-800 text-xs text-white"
              >
                <option value="Social & Engagement">Social &amp; Engagement</option>
                <option value="App & Product Testing">App &amp; Product Testing</option>
                <option value="Community Growth">Community Growth</option>
                <option value="Content & Reviews">Content &amp; Reviews</option>
                <option value="Web3 & On-Chain">Web3 &amp; On-Chain</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-300">Deadline (Optional)</label>
              <input
                type="date"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg bg-[#070B14] border border-slate-800 text-xs text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-300">Workers Required</label>
              <input
                type="number"
                min="1"
                max="5000"
                required
                value={workersRequired}
                onChange={(e) => setWorkersRequired(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg bg-[#070B14] border border-slate-800 font-mono text-xs text-white"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-300">Gross Funding per Worker (NGN)</label>
              <input
                type="number"
                min="50"
                step="10"
                required
                value={rewardNgn}
                onChange={(e) => setRewardNgn(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg bg-[#070B14] border border-slate-800 font-mono text-xs text-white"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-300">Task Description</label>
            <textarea
              rows={2}
              required
              minLength={10}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Summary of campaign goal..."
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#070B14] border border-slate-800 text-xs text-white"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-300">Step-by-Step Instructions</label>
            <textarea
              rows={3}
              required
              minLength={10}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="1. Open link... 2. Complete step... 3. Take screenshot..."
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#070B14] border border-slate-800 text-xs text-white"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-300">Evidence Requirements</label>
            <input
              type="text"
              required
              value={evidenceReq}
              onChange={(e) => setEvidenceReq(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#070B14] border border-slate-800 text-xs text-white"
            />
          </div>

          <div className="flex items-center justify-between">
            <label className="px-3.5 py-2 rounded-lg border border-slate-700 bg-[#070B14] text-xs font-semibold text-slate-200 cursor-pointer inline-flex items-center gap-2">
              <Upload className="w-3.5 h-3.5" />
              <span>{uploadingImg ? 'Uploading...' : 'Task Banner Image (Optional)'}</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleUploadBanner}
                className="hidden"
              />
            </label>
            {taskImageUrl && <span className="text-xs text-emerald-400">Image Ready</span>}
          </div>

          <div className="p-4 rounded-xl bg-[#070B14] border border-slate-800 space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-400">Gross Task Budget (100%)</span>
              <span className="font-mono tabular-nums text-white">{formatNgn(totalBudgetNgn)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">30% Platform Commission (Once)</span>
              <span className="font-mono tabular-nums text-amber-300">
                {formatNgn(commissionNgn)} ({formatBnb(commissionBnb, 6)})
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">70% Worker Escrow Pool</span>
              <span className="font-mono tabular-nums text-emerald-400">
                {formatNgn(escrowNgn)} ({formatBnb(escrowBnb, 6)})
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Worker Net Payout ({workersNum} slots)</span>
              <span className="font-mono tabular-nums text-[#38BDF8]">
                {formatNgn(netWorkerNgn)} / worker
              </span>
            </div>
            <div className="flex justify-between font-bold pt-1.5 border-t border-slate-800">
              <span className="text-white">Total Due ({userCur} / BNB)</span>
              <span className="font-mono tabular-nums text-[#FDE68A]">
                {formatFiat(totalBudgetLocal, userCur)} · {formatBnb(totalBudgetBnb, 6)}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setFundingMethod('wallet_balance')}
              className={`py-2 px-3 rounded-lg text-xs font-semibold border ${
                fundingMethod === 'wallet_balance'
                  ? 'bg-[#2563EB]/20 border-[#2563EB] text-white'
                  : 'bg-[#070B14] border-slate-800 text-slate-400'
              }`}
            >
              Wallet Balance
            </button>
            <button
              type="button"
              onClick={() => setFundingMethod('bnb_onchain')}
              className={`py-2 px-3 rounded-lg text-xs font-semibold border ${
                fundingMethod === 'bnb_onchain'
                  ? 'bg-[#D4AF37]/20 border-[#D4AF37] text-[#FDE68A]'
                  : 'bg-[#070B14] border-slate-800 text-slate-400'
              }`}
            >
              Connected BNB Wallet
            </button>
          </div>

          <button
            type="submit"
            disabled={submitting || uploadingImg || !isActivated || isWrongRole}
            className="w-full py-3 rounded-lg bg-[#D4AF37] hover:bg-[#EAB308] disabled:opacity-50 text-[#070B14] text-sm font-bold flex items-center justify-center gap-2"
          >
            <Wallet className="w-4 h-4" />
            <span>
              {submitting ? 'Funding & Publishing...' : `Fund ${formatBnb(totalBudgetBnb, 5)} & Publish Task`}
            </span>
          </button>
        </form>

        {/* Right Column: Review Queue, Active/Completed Campaigns & Spending History */}
        <div className="lg:col-span-7 space-y-5">
          <div className="flex flex-wrap gap-1.5 p-1 bg-[#0D1424] border border-slate-800 rounded-xl">
            {[
              { id: 'reviews', label: `Review Submissions (${pendingReviews.length})` },
              { id: 'active', label: `Active Campaigns (${activeCampaigns.length})` },
              { id: 'completed', label: `Completed (${completedCampaigns.length})` },
              { id: 'spending', label: `Payment History (${myTasks.length + spendingHistory.length})` },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setCampaignTab(item.id as CampaignTab)}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
                  campaignTab === item.id ? 'bg-[#2563EB] text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {campaignTab === 'reviews' && (
          <div className="bg-[#0D1424] border border-slate-800 rounded-xl overflow-hidden">
            <div className="p-5 border-b border-slate-800">
              <h2 className="text-base font-bold text-white">Submitted Worker Evidence ({pendingReviews.length} pending)</h2>
              <p className="text-xs text-slate-400">
                Approve verified work to release 100% of the allocated worker reward directly from task escrow.
              </p>
            </div>
            <div className="divide-y divide-slate-800/70">
              {reviewQueue.length === 0 ? (
                <p className="p-8 text-center text-xs text-slate-400">No worker submissions received yet.</p>
              ) : (
                reviewQueue.map((sub) => (
                  <div key={sub.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-white">{sub.task_title}</span>
                        <span
                          className={`font-semibold capitalize ${
                            sub.status === 'approved'
                              ? 'text-emerald-400'
                              : sub.status === 'pending'
                              ? 'text-amber-300'
                              : 'text-rose-400'
                          }`}
                        >
                          · {sub.status}
                        </span>
                      </div>
                      <p className="text-slate-400">
                        Worker: <span className="text-slate-200">{sub.worker_name || sub.worker_email}</span>
                      </p>
                      {sub.proof_text && <p className="text-slate-300">{sub.proof_text}</p>}
                      <div className="flex flex-wrap gap-3">
                        {sub.proof_url && (
                          <a
                            href={sub.proof_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[#38BDF8] hover:underline inline-flex items-center gap-1"
                          >
                            Proof Link <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        {sub.evidence_image_url && (
                          <button
                            type="button"
                            onClick={() => setPreviewEvidenceUrl(sub.evidence_image_url || null)}
                            className="text-[#FDE68A] hover:underline inline-flex items-center gap-1"
                          >
                            <Eye className="w-3 h-3" /> Preview Screenshot
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {sub.status === 'pending' ? (
                        <>
                          <button
                            type="button"
                            disabled={busySubId === sub.id}
                            onClick={() => handleReviewSubmission(sub.id, 'approve')}
                            className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold inline-flex items-center gap-1"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                          </button>
                          <button
                            type="button"
                            disabled={busySubId === sub.id}
                            onClick={() => {
                              setRejectTarget(sub);
                              setRejectReason('');
                            }}
                            className="px-3.5 py-2 rounded-lg bg-rose-600/90 hover:bg-rose-500 text-white font-semibold inline-flex items-center gap-1"
                          >
                            <XCircle className="w-3.5 h-3.5" /> Reject
                          </button>
                        </>
                      ) : (
                        <span className="font-mono text-slate-400">
                          {formatReceiptDate(sub.reviewed_at || sub.submitted_at)}
                        </span>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
          )}

          {(campaignTab === 'active' || campaignTab === 'completed') && (
          <div className="bg-[#0D1424] border border-slate-800 rounded-xl overflow-hidden">
            <div className="p-5 border-b border-slate-800">
              <h2 className="text-base font-bold text-white">
                {campaignTab === 'active'
                  ? `Active Campaigns (${activeCampaigns.length})`
                  : `Completed Campaigns (${completedCampaigns.length})`}
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-[11px] text-slate-400">
                    <th className="py-3 px-4">Campaign</th>
                    <th className="py-3 px-4 text-right">Workers</th>
                    <th className="py-3 px-4 text-right">Remaining Escrow</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Receipt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {(campaignTab === 'active' ? activeCampaigns : completedCampaigns).length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-400">
                        No campaigns in this section yet.
                      </td>
                    </tr>
                  ) : (
                    (campaignTab === 'active' ? activeCampaigns : completedCampaigns).map((t) => (
                      <tr key={t.id} className="hover:bg-[#111A2E]/60">
                        <td className="py-3 px-4">
                          <p className="font-bold text-white">{t.title}</p>
                          <p className="text-[11px] text-slate-400">{t.category}</p>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-white">
                          {t.completed_workers}/{t.workers_required}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-[#FDE68A]">
                          {formatBnb(t.remaining_budget_bnb ?? t.total_budget_bnb, 5)}
                        </td>
                        <td className="py-3 px-4 font-semibold capitalize text-[#38BDF8]">{t.status}</td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setReceipt({
                                id: t.id,
                                reference: t.funding_reference || t.id,
                                tx_hash: t.funding_tx_hash,
                                transaction_type: 'task_funding',
                                gross_amount: t.total_budget_bnb,
                                platform_fee: Math.round(Number(t.total_budget_bnb || 0) * 0.3 * 1e8) / 1e8,
                                net_amount: Math.round(Number(t.total_budget_bnb || 0) * 0.7 * 1e8) / 1e8,
                                status: t.status,
                                description: `Campaign Funding: ${t.title} (${t.workers_required} slots)`,
                                created_at: t.created_at,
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

          {campaignTab === 'spending' && (
          <div className="bg-[#0D1424] border border-slate-800 rounded-xl overflow-hidden">
            <div className="p-5 border-b border-slate-800">
              <h2 className="text-base font-bold text-white">Employer Spending &amp; Worker Payout History</h2>
              <p className="text-xs text-slate-400">
                Tracks campaign funding (30% fee + 70% escrow) and individual escrow releases to workers.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-[11px] text-slate-400">
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Event &amp; Reference</th>
                    <th className="py-3 px-4 text-right">Amount</th>
                    <th className="py-3 px-4 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {myTasks.length === 0 && spendingHistory.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-8 text-center text-slate-400">
                        No spending or payout history recorded yet.
                      </td>
                    </tr>
                  ) : (
                    <>
                      {myTasks.map((t) => (
                        <tr key={`fund-${t.id}`} className="hover:bg-[#111A2E]/60">
                          <td className="py-3 px-4 text-slate-400 whitespace-nowrap">
                            {formatReceiptDate(t.created_at)}
                          </td>
                          <td className="py-3 px-4">
                            <p className="font-semibold text-white">Funded: {t.title}</p>
                            <p className="font-mono text-[11px] text-slate-400">{t.funding_reference || t.id}</p>
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-[#FDE68A]">
                            {formatBnb(t.total_budget_bnb, 6)}
                          </td>
                          <td className="py-3 px-4 text-right capitalize text-[#38BDF8]">{t.status}</td>
                        </tr>
                      ))}
                      {spendingHistory.map((p) => (
                        <tr key={`pay-${p.id}`} className="hover:bg-[#111A2E]/60">
                          <td className="py-3 px-4 text-slate-400 whitespace-nowrap">
                            {formatReceiptDate(p.created_at)}
                          </td>
                          <td className="py-3 px-4">
                            <p className="font-semibold text-white">
                              Escrow Release · {p.task_title || p.task_id}
                            </p>
                            <p className="text-[11px] text-slate-400">
                              Paid to {p.worker_email || p.worker_id} · {p.reference}
                            </p>
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-400">
                            {formatBnb(p.net_worker_bnb, 6)}
                          </td>
                          <td className="py-3 px-4 text-right capitalize text-emerald-400">{p.status}</td>
                        </tr>
                      ))}
                    </>
                  )}
                </tbody>
              </table>
            </div>
          </div>
          )}
        </div>
      </div>

      <CommunityActionStrip
        title="Employer Community & Support"
        subtitle="Need help funding task escrow or reviewing worker submissions? Connect with our community on Telegram and WhatsApp."
      />

      {rejectTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setRejectTarget(null)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleReviewSubmission(rejectTarget.id, 'reject', rejectReason);
            }}
            className="w-full max-w-md bg-[#0D1424] border border-slate-800 rounded-xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-bold text-white">Rejection Reason Required</h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Task: {rejectTarget.task_title} · Worker: {rejectTarget.worker_name || rejectTarget.worker_email}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-300">Explain what is missing or invalid</label>
              <textarea
                rows={3}
                required
                minLength={3}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="e.g. Screenshot does not show the verified follow button or username..."
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#070B14] border border-slate-800 text-xs text-white focus:outline-none focus:border-rose-500"
              />
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="px-4 py-2 rounded-lg border border-slate-700 text-xs font-semibold text-slate-300 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busySubId === rejectTarget.id || rejectReason.trim().length < 3}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-bold"
              >
                {busySubId === rejectTarget.id ? 'Declining...' : 'Confirm Rejection'}
              </button>
            </div>
          </form>
        </div>
      )}

      {previewEvidenceUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPreviewEvidenceUrl(null)}
        >
          <div
            className="max-w-3xl w-full bg-[#0D1424] border border-slate-800 rounded-xl p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-white">Submitted Worker Screenshot</p>
              <button
                type="button"
                onClick={() => setPreviewEvidenceUrl(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={previewEvidenceUrl}
              alt="Worker evidence screenshot"
              className="w-full max-h-[75vh] object-contain rounded-lg bg-[#070B14]"
            />
          </div>
        </div>
      )}

      <ReceiptModal
        receipt={receipt}
        explorerUrl={publicConfig.explorerUrl}
        onClose={() => setReceipt(null)}
      />
    </div>
  );
};

export const CreatorDashboardPage: React.FC = () => (
  <AppShell activePath="/employer/dashboard">
    <CreatorInner />
  </AppShell>
);
