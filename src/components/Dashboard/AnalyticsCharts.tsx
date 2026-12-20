import { useMemo, useState, type ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  BarChart3,
  Boxes,
  CalendarClock,
  CreditCard,
  FileCheck,
  Layers,
  PieChart,
  Trophy,
  UserCheck,
  Users,
  Warehouse,
  ArrowLeftRight,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useData } from "@/contexts/DataContext";
import { useAuth } from "@/contexts/AuthContext";
import { formatCurrency } from "@/lib/format";
import type { AppDocument } from "@/types";

const SERIES_1 = "var(--chart-series-1)";
const SERIES_2 = "var(--chart-series-2)";
const SERIES_3 = "var(--chart-series-3)";

const tooltipStyle = {
  backgroundColor: "hsl(var(--card))",
  border: "1px solid hsl(var(--border))",
  borderRadius: "0.5rem",
  fontSize: "0.875rem",
};

const formatNumber = (value: number) =>
  value.toLocaleString("pt-PT", { maximumFractionDigits: 2 });
const compactNumber = (value: number) =>
  value.toLocaleString("pt-PT", {
    notation: "compact",
    maximumFractionDigits: 1,
  });

interface BarRow {
  label: string;
  value: number;
  /** Optional text shown instead of the formatted value (e.g. "12 · 40%"). */
  display?: string;
  /** Optional bar color; defaults to the primary series color. */
  color?: string;
}

/** A ranked list: name, a bar proportional to the largest value, and the figure. Readable without color. */
function BarList({
  rows,
  format = formatCurrency,
  empty,
}: {
  rows: BarRow[];
  format?: (v: number) => string;
  empty: string;
}) {
  const max = Math.max(...rows.map((r) => Math.abs(r.value)), 0);
  if (rows.length === 0 || max === 0) {
    return (
      <p className="text-sm text-muted-foreground text-center py-8">{empty}</p>
    );
  }
  return (
    <ul className="space-y-3">
      {rows.map((row) => (
        <li
          key={row.label}
          title={`${row.label}: ${row.display ?? format(row.value)}`}
        >
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate text-foreground">{row.label}</span>
            <span className="shrink-0 font-medium tabular-nums text-foreground">
              {row.display ?? format(row.value)}
            </span>
          </div>
          <div className="mt-1 h-2 rounded-full bg-muted">
            <div
              className="h-2 rounded-full"
              style={{
                width: `${row.value === 0 ? 0 : Math.max((Math.abs(row.value) / max) * 100, 1)}%`,
                backgroundColor: row.color ?? SERIES_1,
              }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

function ChartCard({
  title,
  icon: Icon,
  children,
  className,
}: {
  title: string;
  icon: typeof BarChart3;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Card className={className}>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Icon className="h-4 w-4 text-primary" />
          <span>{title}</span>
        </CardTitle>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

const PERIODS: Record<string, string> = {
  "30": "Últimos 30 dias",
  "90": "Últimos 3 meses",
  "365": "Último ano",
};

const METHOD_LABEL: Record<string, string> = {
  numerario: "Numerário",
  cheque: "Cheque",
  transferencia: "Transferência",
};

function topN(map: Map<string, number>, n: number): BarRow[] {
  return [...map.entries()]
    .filter(([, value]) => value > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([label, value]) => ({ label, value }));
}

function addTo(map: Map<string, number>, key: string, amount: number) {
  map.set(key, (map.get(key) ?? 0) + amount);
}

/** Net value of a line after the document's discount, so category/product totals add up to what was invoiced. */
function discountFactor(doc: AppDocument) {
  const gross = doc.subtotalProducts + doc.subtotalServices;
  return gross > 0 ? (gross - doc.discountValue) / gross : 1;
}

export function AnalyticsCharts() {
  const {
    documents,
    payments,
    products,
    services,
    categories,
    stockMovements,
  } = useData();
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const [period, setPeriod] = useState("30");

  const fromDate = useMemo(() => {
    const date = new Date();
    date.setDate(date.getDate() - Number(period));
    date.setHours(0, 0, 0, 0);
    return date;
  }, [period]);

  // Invoices that count as sales: not canceled, not drafts.
  const invoices = useMemo(
    () =>
      documents.filter(
        (d) =>
          d.type === "FACT" && d.status !== "canceled" && d.status !== "draft",
      ),
    [documents],
  );
  const periodInvoices = useMemo(
    () => invoices.filter((d) => new Date(d.createdAt) >= fromDate),
    [invoices, fromDate],
  );

  // 1. Invoiced vs received, last 12 months (fixed window, independent of the period filter).
  const monthly = useMemo(() => {
    const months: Array<{
      key: string;
      label: string;
      faturado: number;
      recebido: number;
    }> = [];
    const now = new Date();
    for (let i = 11; i >= 0; i--) {
      const date = new Date(now.getFullYear(), now.getMonth() - i, 1);
      months.push({
        key: `${date.getFullYear()}-${date.getMonth()}`,
        label: date
          .toLocaleDateString("pt-PT", { month: "short", year: "2-digit" })
          .replace(".", ""),
        faturado: 0,
        recebido: 0,
      });
    }
    const byKey = new Map(months.map((m) => [m.key, m]));
    const keyOf = (iso: string) => {
      const d = new Date(iso);
      return `${d.getFullYear()}-${d.getMonth()}`;
    };
    for (const inv of invoices) {
      const month = byKey.get(keyOf(inv.createdAt));
      if (month) month.faturado += inv.total;
    }
    for (const payment of payments) {
      const month = byKey.get(keyOf(payment.paymentDate));
      if (month) month.recebido += payment.amount;
    }
    return months;
  }, [invoices, payments]);

  // 2-4. Sales by category, products vs services, top products.
  const { byCategory, productVsService, topProducts } = useMemo(() => {
    const categoryName = new Map(categories.map((c) => [c.id, c.name]));
    const productCategory = new Map(
      products.map((p) => [p.id, categoryName.get(p.categoryId) ?? p.category]),
    );
    const serviceCategory = new Map(
      services.map((s) => [s.id, categoryName.get(s.categoryId) ?? s.category]),
    );

    const category = new Map<string, number>();
    const product = new Map<string, number>();
    let productsTotal = 0;
    let servicesTotal = 0;

    for (const inv of periodInvoices) {
      const factor = discountFactor(inv);
      for (const item of inv.items) {
        const net = item.lineTotal * factor;
        if (item.itemType === "product") {
          productsTotal += net;
          addTo(product, item.description, net);
          addTo(
            category,
            productCategory.get(item.itemId) ?? "Sem categoria",
            net,
          );
        } else {
          servicesTotal += net;
          addTo(
            category,
            serviceCategory.get(item.itemId) ?? "Sem categoria",
            net,
          );
        }
      }
    }

    const total = productsTotal + servicesTotal;
    const pct = (v: number) =>
      total > 0 ? ` · ${Math.round((v / total) * 100)}%` : "";
    return {
      byCategory: topN(category, 8),
      productVsService: [
        {
          label: "Produtos",
          value: productsTotal,
          display: formatCurrency(productsTotal) + pct(productsTotal),
        },
        {
          label: "Serviços",
          value: servicesTotal,
          display: formatCurrency(servicesTotal) + pct(servicesTotal),
          color: SERIES_2,
        },
      ],
      topProducts: topN(product, 10),
    };
  }, [periodInvoices, categories, products, services]);

  // 5. Top clients.
  const topClients = useMemo(() => {
    const map = new Map<string, number>();
    for (const inv of periodInvoices)
      addTo(map, inv.clientName || "Sem nome", inv.total);
    return topN(map, 10);
  }, [periodInvoices]);

  // 6. Invoices by current status (all time).
  const invoiceStatus = useMemo(() => {
    const groups: Array<{ key: string; label: string; color: string }> = [
      { key: "paid", label: "Pagas", color: "hsl(var(--success))" },
      { key: "issued", label: "Por pagar (dentro do prazo)", color: SERIES_1 },
      { key: "overdue", label: "Vencidas", color: "hsl(var(--warning))" },
      {
        key: "canceled",
        label: "Anuladas",
        color: "hsl(var(--muted-foreground))",
      },
    ];
    const facts = documents.filter(
      (d) => d.type === "FACT" && d.status !== "draft",
    );
    return groups.map((g) => {
      const docs = facts.filter((d) => d.displayStatus === g.key);
      const total = docs.reduce((s, d) => s + d.total, 0);
      return {
        label: g.label,
        value: total,
        color: g.color,
        display: `${docs.length} · ${formatCurrency(total)}`,
      };
    });
  }, [documents]);

  // 7. Aging of open balances.
  const aging = useMemo(() => {
    const buckets = [
      { label: "Sem data de vencimento", value: 0 },
      { label: "Ainda no prazo", value: 0 },
      { label: "1–30 dias em atraso", value: 0 },
      { label: "31–60 dias em atraso", value: 0 },
      { label: "61–90 dias em atraso", value: 0 },
      { label: "Mais de 90 dias em atraso", value: 0 },
    ];
    const today = Date.now();
    for (const inv of invoices) {
      if (inv.status === "paid") continue;
      const open = inv.total - (inv.paidAmount ?? 0);
      if (open <= 0.01) continue;
      // Same rule as the server's "Vencida" status: only invoices with a past due date are late.
      if (!inv.dueDate) {
        buckets[0].value += open;
        continue;
      }
      const daysLate = Math.floor(
        (today - new Date(inv.dueDate).getTime()) / 86_400_000,
      );
      const index =
        daysLate <= 0
          ? 1
          : daysLate <= 30
            ? 2
            : daysLate <= 60
              ? 3
              : daysLate <= 90
                ? 4
                : 5;
      buckets[index].value += open;
    }
    const color = [
      "hsl(var(--muted-foreground))",
      SERIES_1,
      "hsl(var(--warning))",
    ];
    return buckets.map((b, i) => ({
      ...b,
      color: color[i] ?? "hsl(var(--destructive))",
    }));
  }, [invoices]);

  // 8. Received by payment method.
  const byMethod = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of payments) {
      if (new Date(p.paymentDate) < fromDate) continue;
      addTo(map, METHOD_LABEL[p.method] ?? p.method, p.amount);
    }
    return topN(map, 3);
  }, [payments, fromDate]);

  // 9. Quotation conversion.
  const quotations = useMemo(() => {
    const quotes = documents.filter(
      (d) => d.type === "COT" && new Date(d.createdAt) >= fromDate,
    );
    const count = (pred: (d: AppDocument) => boolean) =>
      quotes.filter(pred).length;
    const accepted = count((d) => d.status === "accepted");
    const rejected = count((d) => d.status === "rejected");
    const expired = count((d) => d.displayStatus === "expired");
    const pending = quotes.length - accepted - rejected - expired;
    const pct = (n: number) =>
      quotes.length > 0 ? ` · ${Math.round((n / quotes.length) * 100)}%` : "";
    return {
      total: quotes.length,
      rows: [
        {
          label: "Aceites",
          value: accepted,
          display: `${accepted}${pct(accepted)}`,
          color: "hsl(var(--success))",
        },
        {
          label: "Pendentes",
          value: pending,
          display: `${pending}${pct(pending)}`,
          color: SERIES_1,
        },
        {
          label: "Expiradas",
          value: expired,
          display: `${expired}${pct(expired)}`,
          color: "hsl(var(--warning))",
        },
        {
          label: "Rejeitadas",
          value: rejected,
          display: `${rejected}${pct(rejected)}`,
          color: "hsl(var(--destructive))",
        },
      ],
    };
  }, [documents, fromDate]);

  // 10. Stock in vs out, by week (admin only: movements are only loaded for admins).
  const stockFlow = useMemo(() => {
    if (!isAdmin) return [];
    const weeks = new Map<
      string,
      { label: string; start: number; entradas: number; saidas: number }
    >();
    for (const m of stockMovements) {
      const date = new Date(m.createdAt);
      if (date < fromDate) continue;
      const start = new Date(date);
      start.setHours(0, 0, 0, 0);
      start.setDate(start.getDate() - ((start.getDay() + 6) % 7)); // Monday
      const key = start.toISOString().slice(0, 10);
      const week = weeks.get(key) ?? {
        label: start.toLocaleDateString("pt-PT", {
          day: "2-digit",
          month: "2-digit",
        }),
        start: start.getTime(),
        entradas: 0,
        saidas: 0,
      };
      if (m.type === "credit") week.entradas += m.quantity;
      else week.saidas += m.quantity;
      weeks.set(key, week);
    }
    return [...weeks.values()].sort((a, b) => a.start - b.start);
  }, [stockMovements, fromDate, isAdmin]);

  // 11. Stock value by category.
  const stockValue = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of products)
      if (p.stock > 0)
        addTo(map, p.category || "Sem categoria", p.price * p.stock);
    return topN(map, 8);
  }, [products]);

  // 12. Sales by operator (admin only).
  const byOperator = useMemo(() => {
    const map = new Map<string, number>();
    for (const inv of periodInvoices)
      addTo(map, inv.operator?.name ?? "Desconhecido", inv.total);
    return topN(map, 10);
  }, [periodInvoices]);

  const periodLabel = PERIODS[period].toLowerCase();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-foreground">Análise</h2>
          <p className="text-sm text-muted-foreground">
            Faturas anuladas não entram nos totais de vendas
          </p>
        </div>
        <Select value={period} onValueChange={setPeriod}>
          <SelectTrigger className="w-48">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(PERIODS).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <ChartCard
        title="Faturado vs Recebido (últimos 12 meses)"
        icon={BarChart3}
      >
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={monthly}
              margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
              barGap={2}
            >
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                className="stroke-border"
              />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 12 }}
                className="[&_text]:fill-muted-foreground"
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tickFormatter={compactNumber}
                tick={{ fontSize: 12 }}
                className="[&_text]:fill-muted-foreground"
                axisLine={false}
                tickLine={false}
                width={48}
              />
              <Tooltip
                formatter={(value: number, name: string) => [
                  formatCurrency(value),
                  name === "faturado" ? "Faturado" : "Recebido",
                ]}
                contentStyle={tooltipStyle}
                cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }}
              />
              <Legend
                formatter={(value) =>
                  value === "faturado" ? "Faturado" : "Recebido"
                }
                wrapperStyle={{ fontSize: 13 }}
              />
              <Bar dataKey="faturado" fill={SERIES_1} radius={[4, 4, 0, 0]} />
              <Bar dataKey="recebido" fill={SERIES_3} radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </ChartCard>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <ChartCard title="Faturas por Estado" icon={FileCheck}>
          <BarList rows={invoiceStatus} empty="Sem faturas" />
        </ChartCard>
        <ChartCard title="Valor em Aberto por Atraso" icon={CalendarClock}>
          <BarList rows={aging} empty="Não há valores em aberto" />
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <ChartCard
          title={`Vendas por Categoria (${periodLabel})`}
          icon={Layers}
        >
          <BarList rows={byCategory} empty="Sem vendas no período" />
        </ChartCard>
        <ChartCard title={`Top 10 Produtos (${periodLabel})`} icon={Trophy}>
          <BarList
            rows={topProducts}
            empty="Sem vendas de produtos no período"
          />
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <ChartCard title={`Top 10 Clientes (${periodLabel})`} icon={Users}>
          <BarList rows={topClients} empty="Sem vendas no período" />
        </ChartCard>
        {isAdmin ? (
          <ChartCard
            title={`Vendas por Operador (${periodLabel})`}
            icon={UserCheck}
          >
            <BarList rows={byOperator} empty="Sem vendas no período" />
          </ChartCard>
        ) : (
          <ChartCard title="Valor em Stock por Categoria" icon={Warehouse}>
            <BarList rows={stockValue} empty="Sem produtos em stock" />
          </ChartCard>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <ChartCard
          title={`Produtos vs Serviços (${periodLabel})`}
          icon={PieChart}
        >
          <BarList rows={productVsService} empty="Sem vendas no período" />
        </ChartCard>
        <ChartCard
          title={`Recebido por Método (${periodLabel})`}
          icon={CreditCard}
        >
          <BarList rows={byMethod} empty="Sem recebimentos no período" />
        </ChartCard>
        <ChartCard
          title={`Cotações (${quotations.total} no período)`}
          icon={ArrowLeftRight}
        >
          <BarList
            rows={quotations.rows}
            format={formatNumber}
            empty="Sem cotações no período"
          />
        </ChartCard>
      </div>

      {isAdmin && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <ChartCard title="Valor em Stock por Categoria" icon={Warehouse}>
            <BarList rows={stockValue} empty="Sem produtos em stock" />
          </ChartCard>
          <ChartCard
            className="lg:col-span-2"
            title={`Entradas vs Saídas de Stock por Semana (${periodLabel})`}
            icon={Boxes}
          >
            {stockFlow.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-8">
                Sem movimentações no período
              </p>
            ) : (
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={stockFlow}
                    margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                    barGap={2}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      vertical={false}
                      className="stroke-border"
                    />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 12 }}
                      className="[&_text]:fill-muted-foreground"
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={compactNumber}
                      tick={{ fontSize: 12 }}
                      className="[&_text]:fill-muted-foreground"
                      axisLine={false}
                      tickLine={false}
                      width={48}
                    />
                    <Tooltip
                      formatter={(value: number, name: string) => [
                        formatNumber(value),
                        name === "entradas" ? "Entradas" : "Saídas",
                      ]}
                      labelFormatter={(label) => `Semana de ${label}`}
                      contentStyle={tooltipStyle}
                      cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }}
                    />
                    <Legend
                      formatter={(value) =>
                        value === "entradas" ? "Entradas" : "Saídas"
                      }
                      wrapperStyle={{ fontSize: 13 }}
                    />
                    <Bar
                      dataKey="entradas"
                      fill={SERIES_3}
                      radius={[4, 4, 0, 0]}
                    />
                    <Bar
                      dataKey="saidas"
                      fill={SERIES_2}
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </ChartCard>
        </div>
      )}
    </div>
  );
}
