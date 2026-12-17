"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Pencil, Plus, Scissors, Trash2, Wallet, X } from "lucide-react";
import {
  createIncomeSource,
  deleteIncomeSource,
  setExpenseAllocation,
  updateIncomeSource,
  type AllocatableExpense,
  type IncomeSource,
  type IncomeSourcesData,
} from "@/app/income-sources-actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { TableEmptyState } from "@/components/ui/table-empty-state";
import { formatCurrency, formatDisplayDate } from "@/lib/format";
import {
  dataCardContentClass,
  dataCardHeaderClass,
  dataCardTitleClass,
  dataTableHeaderRowClass,
} from "@/lib/premium-data-card";
import {
  premiumDialogContentClass,
  premiumDialogHeaderClass,
  premiumDialogTitleClass,
  premiumInputClass,
  premiumLabelClass,
  premiumNativeSelectClass,
  premiumSubmitButtonClass,
} from "@/lib/premium-form-dialog";

const SOURCE_COLORS = ["#268ddd", "#10b981", "#f59e0b", "#8b5cf6", "#ef4444", "#14b8a6"];

function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(y!, m! - 1, 1).toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
  });
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

/* ---------- Source add / edit dialog ---------- */

function SourceDialog({
  open,
  onOpenChange,
  source,
  nextColor,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  source: IncomeSource | null;
  nextColor: string;
}) {
  const [name, setName] = useState("");
  const [matchText, setMatchText] = useState("");
  const [color, setColor] = useState(nextColor);
  const [saving, setSaving] = useState(false);

  // Reset fields whenever the dialog is opened from outside
  const [lastOpen, setLastOpen] = useState(false);
  if (open !== lastOpen) {
    setLastOpen(open);
    if (open) {
      setName(source?.name ?? "");
      setMatchText(source?.matchText ?? "");
      setColor(source?.color ?? nextColor);
    }
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      const input = { name, matchText, color };
      if (source) await updateIncomeSource(source.id, input);
      else await createIncomeSource(input);
      toast.success(source ? "Source updated!" : "Source added!");
      onOpenChange(false);
    } catch (error) {
      toast.error(errorMessage(error, "Failed to save source."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={premiumDialogContentClass}>
        <DialogHeader className={premiumDialogHeaderClass}>
          <DialogTitle className={premiumDialogTitleClass}>
            {source ? "Edit Income Source" : "New Income Source"}
          </DialogTitle>
          <p className="text-sm text-slate-500">
            Income transactions whose description or category contains the match
            text count as received from this source.
          </p>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="flex flex-col gap-6 px-8 py-6">
          <div>
            <Label htmlFor="source-name" className={premiumLabelClass}>
              Name
            </Label>
            <Input
              id="source-name"
              className={premiumInputClass}
              value={name}
              placeholder="e.g. Main Job"
              onChange={(e) => setName(e.target.value)}
              required
            />
          </div>
          <div>
            <Label htmlFor="source-match" className={premiumLabelClass}>
              Match text (optional)
            </Label>
            <Input
              id="source-match"
              className={premiumInputClass}
              value={matchText}
              placeholder="Same as name if left empty"
              onChange={(e) => setMatchText(e.target.value)}
            />
          </div>
          <div>
            <span className={premiumLabelClass}>Color</span>
            <div className="flex gap-2">
              {SOURCE_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`Color ${c}`}
                  onClick={() => setColor(c)}
                  className={`h-8 w-8 rounded-full border-2 ${
                    color === c ? "border-slate-900" : "border-transparent"
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </div>
          <div className="flex justify-end">
            <Button type="submit" disabled={saving} className={premiumSubmitButtonClass}>
              {saving ? "Saving..." : source ? "Save Changes" : "Add Source"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ---------- Split dialog ---------- */

function SplitDialog({
  expense,
  sources,
  onClose,
}: {
  expense: AllocatableExpense | null;
  sources: IncomeSource[];
  onClose: () => void;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (expense && expense.id !== currentId) {
    setCurrentId(expense.id);
    const initial: Record<string, string> = {};
    for (const s of sources) {
      const existing = expense.allocations.find((a) => a.sourceId === s.id);
      initial[s.id] = existing ? existing.amount.toFixed(2) : "";
    }
    setValues(initial);
  }
  if (!expense && currentId !== null) setCurrentId(null);

  const sum = Object.values(values).reduce((acc, v) => acc + (parseFloat(v) || 0), 0);
  const remaining = expense ? Math.round((expense.amount - sum) * 100) / 100 : 0;

  function splitEqually() {
    if (!expense || sources.length === 0) return;
    const cents = Math.round(expense.amount * 100);
    const base = Math.floor(cents / sources.length);
    const extra = cents - base * sources.length;
    const next: Record<string, string> = {};
    sources.forEach((s, i) => {
      next[s.id] = ((base + (i < extra ? 1 : 0)) / 100).toFixed(2);
    });
    setValues(next);
  }

  async function handleSave() {
    if (!expense) return;
    setSaving(true);
    try {
      await setExpenseAllocation(
        expense.id,
        sources.map((s) => ({ sourceId: s.id, amount: parseFloat(values[s.id] ?? "") || 0 }))
      );
      toast.success("Expense split saved!");
      onClose();
    } catch (error) {
      toast.error(errorMessage(error, "Failed to save split."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={expense !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className={premiumDialogContentClass}>
        <DialogHeader className={premiumDialogHeaderClass}>
          <DialogTitle className={premiumDialogTitleClass}>Split Expense</DialogTitle>
          {expense ? (
            <p className="text-sm text-slate-500">
              {expense.description} · {formatDisplayDate(expense.date)} ·{" "}
              <span className="font-semibold text-slate-700">
                {formatCurrency(expense.amount)}
              </span>
            </p>
          ) : null}
        </DialogHeader>
        <div className="flex flex-col gap-5 px-8 py-6">
          {sources.map((s) => (
            <div key={s.id} className="flex items-center gap-4">
              <Label
                htmlFor={`split-${s.id}`}
                className="flex w-32 items-center gap-2 text-sm font-semibold text-slate-700"
              >
                <span className="h-3 w-3 rounded-full" style={{ backgroundColor: s.color }} />
                {s.name}
              </Label>
              <Input
                id={`split-${s.id}`}
                type="number"
                step="0.01"
                min="0"
                inputMode="decimal"
                className={premiumInputClass}
                value={values[s.id] ?? ""}
                placeholder="0.00"
                onChange={(e) => setValues((prev) => ({ ...prev, [s.id]: e.target.value }))}
              />
            </div>
          ))}
          <div className="flex items-center justify-between text-sm">
            <Button type="button" variant="outline" onClick={splitEqually}>
              Split equally
            </Button>
            <span
              className={`font-medium tabular-nums ${
                remaining === 0 ? "text-emerald-600" : "text-rose-600"
              }`}
            >
              {remaining === 0
                ? "Adds up ✓"
                : remaining > 0
                  ? `${formatCurrency(remaining)} left to assign`
                  : `${formatCurrency(-remaining)} too much`}
            </span>
          </div>
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={handleSave}
              disabled={saving || remaining !== 0}
              className={premiumSubmitButtonClass}
            >
              {saving ? "Saving..." : "Save Split"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ---------- Main view ---------- */

type Filter = "all" | "unassigned" | string;

export function IncomeSourcesView({
  data,
  period,
}: {
  data: IncomeSourcesData;
  period: string;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [sourceDialogOpen, setSourceDialogOpen] = useState(false);
  const [editingSource, setEditingSource] = useState<IncomeSource | null>(null);
  const [splitting, setSplitting] = useState<AllocatableExpense | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [busyId, setBusyId] = useState<string | null>(null);

  const sourceById = useMemo(
    () => new Map(data.sources.map((s) => [s.id, s])),
    [data.sources]
  );

  const months = useMemo(() => {
    const list = [...data.months];
    if (period !== "all" && !list.includes(period)) list.unshift(period);
    return list;
  }, [data.months, period]);

  const unassigned = data.expenses.filter((e) => e.allocations.length === 0);
  const visibleExpenses = data.expenses.filter((e) => {
    if (filter === "all") return true;
    if (filter === "unassigned") return e.allocations.length === 0;
    return e.allocations.some((a) => a.sourceId === filter);
  });

  if (!data.ready) {
    return (
      <Card>
        <CardContent className="p-8 text-sm text-slate-600">
          The Income Sources tables are not in the database yet. Run{" "}
          <code className="rounded bg-slate-100 px-1">income-sources-init.sql</code>{" "}
          (or upgrade the .deb), then reload this page.
        </CardContent>
      </Card>
    );
  }

  async function assignWhole(expense: AllocatableExpense, sourceId: string) {
    setBusyId(expense.id);
    try {
      await setExpenseAllocation(expense.id, [{ sourceId, amount: expense.amount }]);
    } catch (error) {
      toast.error(errorMessage(error, "Failed to assign expense."));
    } finally {
      setBusyId(null);
    }
  }

  async function clearAssignment(expense: AllocatableExpense) {
    setBusyId(expense.id);
    try {
      await setExpenseAllocation(expense.id, []);
    } catch (error) {
      toast.error(errorMessage(error, "Failed to clear assignment."));
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteSource(source: IncomeSource) {
    if (
      !window.confirm(
        `Delete "${source.name}"? Its expense assignments are removed too. Transactions and accounts are not changed.`
      )
    )
      return;
    try {
      await deleteIncomeSource(source.id);
      toast.success("Source deleted.");
    } catch (error) {
      toast.error(errorMessage(error, "Failed to delete source."));
    }
  }

  const periodText = period === "all" ? "all time" : monthLabel(period);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Income Sources</h1>
          <p className="mt-1 text-sm text-slate-500">
            Report only: shows which income pays for which expenses. Accounts and
            balances are not changed.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <select
            aria-label="Period"
            className={`${premiumNativeSelectClass} h-10 w-48 py-0`}
            value={period}
            disabled={isPending}
            onChange={(e) =>
              startTransition(() => router.push(`/income-sources?period=${e.target.value}`))
            }
          >
            <option value="all">All time</option>
            {months.map((m) => (
              <option key={m} value={m}>
                {monthLabel(m)}
              </option>
            ))}
          </select>
          <Button
            variant="premium"
            onClick={() => {
              setEditingSource(null);
              setSourceDialogOpen(true);
            }}
          >
            <Plus /> New Source
          </Button>
        </div>
      </div>

      {data.sources.length === 0 ? (
        <Card>
          <CardContent className="p-0">
            <TableEmptyState
              icon={Wallet}
              message="No income sources yet."
              description='Add one for each income you want to follow, e.g. "Main Job" and "Side Job".'
            />
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.sources.map((s) => {
            const left = s.received - s.spent;
            const pct = s.received > 0 ? Math.min(100, (s.spent / s.received) * 100) : 0;
            return (
              <Card key={s.id}>
                <CardContent className="p-6">
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="flex items-center gap-2">
                        <span
                          className="h-3 w-3 rounded-full"
                          style={{ backgroundColor: s.color }}
                        />
                        <span className="text-lg font-bold text-slate-800">{s.name}</span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-400">
                        Matches income containing &ldquo;{s.matchText}&rdquo;
                      </p>
                    </div>
                    <div className="flex gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Edit ${s.name}`}
                        onClick={() => {
                          setEditingSource(s);
                          setSourceDialogOpen(true);
                        }}
                      >
                        <Pencil />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Delete ${s.name}`}
                        onClick={() => handleDeleteSource(s)}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  </div>

                  <dl className="mt-5 grid grid-cols-3 gap-2">
                    <div>
                      <dt className="text-xs font-medium uppercase text-slate-400">Received</dt>
                      <dd className="mt-1 font-semibold tabular-nums text-emerald-600">
                        {formatCurrency(s.received)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-medium uppercase text-slate-400">Spent</dt>
                      <dd className="mt-1 font-semibold tabular-nums text-rose-600">
                        {formatCurrency(s.spent)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-medium uppercase text-slate-400">Left</dt>
                      <dd
                        className={`mt-1 font-semibold tabular-nums ${
                          left < 0 ? "text-rose-600" : "text-slate-900"
                        }`}
                      >
                        {formatCurrency(left)}
                      </dd>
                    </div>
                  </dl>
                  <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${pct}%`, backgroundColor: s.color }}
                    />
                  </div>
                  <p className="mt-2 text-xs text-slate-500">
                    {periodText} · left overall:{" "}
                    <span className="font-semibold text-slate-700">
                      {formatCurrency(s.leftAllTime)}
                    </span>
                  </p>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Card>
        <CardHeader className={dataCardHeaderClass}>
          <CardTitle className={dataCardTitleClass}>
            Expenses · {periodText}
            <span className="ml-2 text-sm font-normal text-slate-400">
              {unassigned.length} unassigned
            </span>
          </CardTitle>
          <div className="flex flex-wrap gap-2">
            {[
              { id: "all", label: "All" },
              { id: "unassigned", label: "Unassigned" },
              ...data.sources.map((s) => ({ id: s.id, label: s.name })),
            ].map((f) => (
              <Button
                key={f.id}
                size="sm"
                variant={filter === f.id ? "default" : "outline"}
                onClick={() => setFilter(f.id)}
              >
                {f.label}
              </Button>
            ))}
          </div>
        </CardHeader>
        <CardContent className={dataCardContentClass}>
          <Table>
            <TableHeader>
              <TableRow className={dataTableHeaderRowClass}>
                <TableHead>Date</TableHead>
                <TableHead>Description</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead>Paid from</TableHead>
                <TableHead className="text-right">Assign</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visibleExpenses.length === 0 ? (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={5}>
                    <TableEmptyState
                      icon={Wallet}
                      message="No expenses here."
                      description="Pick another month or filter."
                    />
                  </TableCell>
                </TableRow>
              ) : (
                visibleExpenses.map((e) => (
                  <TableRow key={e.id}>
                    <TableCell className="whitespace-nowrap text-slate-600">
                      {formatDisplayDate(e.date)}
                    </TableCell>
                    <TableCell>
                      <div className="font-medium text-slate-800">{e.description}</div>
                      <div className="text-xs text-slate-400">
                        {e.category}
                        {e.accountName ? ` · ${e.accountName}` : ""}
                      </div>
                    </TableCell>
                    <TableCell className="text-right font-medium tabular-nums text-rose-600">
                      {formatCurrency(e.amount)}
                    </TableCell>
                    <TableCell>
                      {e.allocations.length === 0 ? (
                        <span className="text-xs text-slate-400">Unassigned</span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {e.allocations.map((a) => {
                            const s = sourceById.get(a.sourceId);
                            return (
                              <span
                                key={a.sourceId}
                                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium text-white"
                                style={{ backgroundColor: s?.color ?? "#94a3b8" }}
                              >
                                {s?.name ?? "?"}
                                {e.allocations.length > 1 ? ` ${formatCurrency(a.amount)}` : ""}
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex flex-wrap justify-end gap-1">
                        {data.sources.map((s) => {
                          const isWhole =
                            e.allocations.length === 1 && e.allocations[0]!.sourceId === s.id;
                          return (
                            <Button
                              key={s.id}
                              size="sm"
                              variant={isWhole ? "default" : "outline"}
                              disabled={busyId === e.id || isWhole}
                              title={`Whole amount from ${s.name}`}
                              onClick={() => assignWhole(e, s.id)}
                            >
                              {s.name}
                            </Button>
                          );
                        })}
                        {data.sources.length > 1 ? (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busyId === e.id}
                            title="Split between sources"
                            onClick={() => setSplitting(e)}
                          >
                            <Scissors /> Split
                          </Button>
                        ) : null}
                        {e.allocations.length > 0 ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={busyId === e.id}
                            aria-label="Clear assignment"
                            title="Clear assignment"
                            onClick={() => clearAssignment(e)}
                          >
                            <X />
                          </Button>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
          {data.expensesTruncated ? (
            <p className="border-t border-slate-100 px-6 py-3 text-xs text-slate-500">
              Showing the latest 500 expenses. Pick a month to see the rest.
            </p>
          ) : null}
        </CardContent>
      </Card>

      <SourceDialog
        open={sourceDialogOpen}
        onOpenChange={setSourceDialogOpen}
        source={editingSource}
        nextColor={SOURCE_COLORS[data.sources.length % SOURCE_COLORS.length]!}
      />
      <SplitDialog expense={splitting} sources={data.sources} onClose={() => setSplitting(null)} />
    </div>
  );
}
