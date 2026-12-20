import { useMemo, useRef, useState } from "react";
import { Layout } from "@/components/Layout/Layout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { DollarSign, FileText, Users, Package, Download, Receipt, TrendingUp, AlertTriangle, FileDown, Loader2 } from "lucide-react";
import { Bar, BarChart, Cell, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useToast } from "@/hooks/use-toast";
import { useData } from "@/contexts/DataContext";
import { usePagination } from "@/hooks/use-pagination";
import { TablePagination } from "@/components/TablePagination";
import { formatCurrency } from "@/lib/format";
import { downloadXlsx, type SheetCell, type SheetRow } from "@/lib/spreadsheet";
import { downloadElementAsPdf } from "@/lib/export-pdf";

const STATUS_COLOR: Record<string, string> = {
  ok: "hsl(var(--primary))",
  low: "hsl(var(--warning))",
  out: "hsl(var(--destructive))",
};

export default function Reports() {
  const { products, clients, documents, payments } = useData();
  const [dateRange, setDateRange] = useState("30");
  const [clientFilter, setClientFilter] = useState("all");
  const [reportType, setReportType] = useState("sales");
  const { toast } = useToast();
  const pageRef = useRef<HTMLDivElement>(null);
  const [exportingPdf, setExportingPdf] = useState(false);

  const fromDate = useMemo(() => {
    const date = new Date();
    date.setDate(date.getDate() - Number(dateRange));
    date.setHours(0, 0, 0, 0);
    return date;
  }, [dateRange]);

  const paidInvoices = useMemo(
    () =>
      documents.filter(
        (d) =>
          d.type === "FACT" &&
          d.status === "paid" &&
          new Date(d.createdAt) >= fromDate &&
          (clientFilter === "all" || d.clientId === clientFilter)
      ),
    [documents, fromDate, clientFilter]
  );

  const salesByDay = useMemo(() => {
    const byDay = new Map<string, { label: string; total: number; count: number }>();
    for (const invoice of paidInvoices) {
      const date = new Date(invoice.createdAt);
      const key = date.toISOString().slice(0, 10);
      const entry = byDay.get(key) ?? {
        label: date.toLocaleDateString("pt-PT", { day: "2-digit", month: "2-digit" }),
        total: 0,
        count: 0,
      };
      entry.total += invoice.total;
      entry.count += 1;
      byDay.set(key, entry);
    }
    return [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, v]) => v);
  }, [paidInvoices]);

  const salesData = {
    total: paidInvoices.reduce((sum, i) => sum + i.total, 0),
    count: paidInvoices.length,
    avgTicket: paidInvoices.length > 0 ? paidInvoices.reduce((sum, i) => sum + i.total, 0) / paidInvoices.length : 0,
  };

  const stockRows = useMemo(
    () =>
      products
        .map((p) => {
          const status = p.stock <= 0 ? "out" : p.stock <= p.lowStockThreshold ? "low" : "ok";
          return { name: p.name, stockValue: p.price * p.stock, status };
        })
        .sort((a, b) => b.stockValue - a.stockValue)
        .slice(0, 10),
    [products]
  );

  const stockData = {
    totalProducts: products.length,
    lowStock: products.filter((p) => p.stock <= p.lowStockThreshold).length,
    totalValue: products.reduce((sum, p) => sum + p.price * p.stock, 0),
  };

  const clientBreakdown = useMemo(() => {
    return clients
      .filter((c) => clientFilter === "all" || c.id === clientFilter)
      .map((client) => {
        // Canceled invoices are not owed, so they must not count as invoiced or open balance.
        const clientInvoices = documents.filter(
          (d) =>
            d.type === "FACT" &&
            d.status !== "canceled" &&
            d.clientId === client.id &&
            new Date(d.createdAt) >= fromDate
        );
        const invoiceIds = new Set(clientInvoices.map((i) => i.id));
        const totalInvoiced = clientInvoices.reduce((sum, i) => sum + i.total, 0);
        // Received is measured against the same invoices so that the open balance is consistent.
        const totalReceived = payments
          .flatMap((p) => p.documents)
          .filter((alloc) => invoiceIds.has(alloc.documentId))
          .reduce((sum, alloc) => sum + alloc.amount, 0);
        return {
          clientId: client.id,
          clientName: client.name,
          invoiceCount: clientInvoices.length,
          totalInvoiced,
          totalReceived,
          balance: totalInvoiced - totalReceived,
        };
      })
      .filter((row) => row.invoiceCount > 0 || clientFilter !== "all")
      .sort((a, b) => b.totalInvoiced - a.totalInvoiced);
  }, [clients, documents, payments, fromDate, clientFilter]);

  const topClientsChart = clientBreakdown.slice(0, 8).map((c) => ({
    label: c.clientName.length > 14 ? `${c.clientName.slice(0, 14)}…` : c.clientName,
    total: c.totalInvoiced,
  }));

  const {
    pageItems: clientBreakdownPage,
    page: clientPage,
    setPage: setClientPage,
    pageSize: clientPageSize,
    setPageSize: setClientPageSize,
    totalPages: clientTotalPages,
    totalItems: clientTotalItems,
  } = usePagination(clientBreakdown);

  const startOfMonth = new Date();
  startOfMonth.setDate(1);
  startOfMonth.setHours(0, 0, 0, 0);

  const clientsData = {
    total: clients.length,
    activeMonth: clients.length,
    newMonth: clients.filter((c) => new Date(c.createdAt) >= startOfMonth).length,
  };

  const [selectedMonth, setSelectedMonth] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  });

  const monthlyPaidInvoices = useMemo(() => {
    const [year, month] = selectedMonth.split("-").map(Number);
    return documents.filter((d) => {
      if (d.type !== "FACT" || d.status !== "paid") return false;
      const date = new Date(d.createdAt);
      return date.getFullYear() === year && date.getMonth() + 1 === month;
    });
  }, [documents, selectedMonth]);

  const monthlyReport = useMemo(() => {
    const netTotal = monthlyPaidInvoices.reduce(
      (sum, d) => sum + (d.subtotalProducts + d.subtotalServices - d.discountValue),
      0
    );
    const vatTotal = monthlyPaidInvoices.reduce((sum, d) => sum + d.vatValue, 0);

    const productSales = new Map<string, number>();
    for (const invoice of monthlyPaidInvoices) {
      for (const item of invoice.items) {
        if (item.itemType !== "product") continue;
        productSales.set(item.description, (productSales.get(item.description) ?? 0) + item.quantity);
      }
    }
    const topProducts = [...productSales.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([name, quantity]) => ({ name, quantity }));

    return { netTotal, vatTotal, salesCount: monthlyPaidInvoices.length, topProducts };
  }, [monthlyPaidInvoices]);

  const lowStockProducts = useMemo(
    () => products.filter((p) => p.stock <= p.lowStockThreshold).sort((a, b) => a.stock - b.stock),
    [products]
  );

  const {
    pageItems: topProductsPage,
    page: topProductsPageNum,
    setPage: setTopProductsPage,
    pageSize: topProductsPageSize,
    setPageSize: setTopProductsPageSize,
    totalPages: topProductsTotalPages,
    totalItems: topProductsTotalItems,
  } = usePagination(monthlyReport.topProducts);

  const {
    pageItems: lowStockPage,
    page: lowStockPageNum,
    setPage: setLowStockPage,
    pageSize: lowStockPageSize,
    setPageSize: setLowStockPageSize,
    totalPages: lowStockTotalPages,
    totalItems: lowStockTotalItems,
  } = usePagination(lowStockProducts);

  const handleExportReport = async () => {
    const today = new Date().toISOString().slice(0, 10);
    const periodLabel = `Últimos ${dateRange} dias`;
    const clientLabel =
      clientFilter === "all" ? "Todos os Clientes" : clients.find((c) => c.id === clientFilter)?.name ?? "";
    const statusLabel: Record<string, string> = { ok: "OK", low: "Stock Baixo", out: "Sem Stock" };
    const title = (text: string, ...rest: SheetCell[]): SheetRow => ({ style: "title", cells: [text, ...rest] });
    const header = (...cells: SheetCell[]): SheetRow => ({ style: "header", cells });
    const total = (...cells: SheetCell[]): SheetRow => ({ style: "total", cells });

    let filename: string;
    let sheetName: string;
    let rows: SheetRow[];

    switch (reportType) {
      case "inventory":
        filename = `relatorio-inventario-${today}.xlsx`;
        sheetName = "Inventário";
        rows = [
          title("Relatório de Inventário"),
          ["Total de Produtos", stockData.totalProducts],
          ["Stock Baixo", stockData.lowStock],
          ["Valor Total em Stock (MT)", stockData.totalValue],
          [],
          header("Produto", "Stock", "Limite Stock Baixo", "Preço (MT)", "Valor em Stock (MT)", "Estado"),
          ...[...products]
            .sort((a, b) => b.price * b.stock - a.price * a.stock)
            .map((p) => {
              const status = p.stock <= 0 ? "out" : p.stock <= p.lowStockThreshold ? "low" : "ok";
              return [p.name, p.stock, p.lowStockThreshold, p.price, p.price * p.stock, statusLabel[status]];
            }),
        ];
        break;
      case "clients":
        filename = `relatorio-clientes-${today}.xlsx`;
        sheetName = "Clientes";
        rows = [
          title("Vendas, Faturas e Recibos por Cliente"),
          ["Período", periodLabel],
          ["Cliente", clientLabel],
          [],
          header("Cliente", "Nº Faturas", "Total Faturado (MT)", "Total Recebido (MT)", "Saldo em Aberto (MT)"),
          ...clientBreakdown.map((r) => [r.clientName, r.invoiceCount, r.totalInvoiced, r.totalReceived, r.balance]),
          total(
            "TOTAL",
            clientBreakdown.reduce((s, r) => s + r.invoiceCount, 0),
            clientBreakdown.reduce((s, r) => s + r.totalInvoiced, 0),
            clientBreakdown.reduce((s, r) => s + r.totalReceived, 0),
            clientBreakdown.reduce((s, r) => s + r.balance, 0)
          ),
        ];
        break;
      case "monthly":
        filename = `relatorio-mensal-${selectedMonth}.xlsx`;
        sheetName = "Mensal";
        rows = [
          title("Relatório Mensal", selectedMonth),
          ["Valor Líquido Total (MT)", monthlyReport.netTotal],
          ["Valor do IVA Total (MT)", monthlyReport.vatTotal],
          ["Quantidade de Vendas Feitas", monthlyReport.salesCount],
          [],
          title("Produtos que Mais Saíram"),
          header("Produto", "Qtd Vendida"),
          ...monthlyReport.topProducts.map((p) => [p.name, p.quantity]),
          [],
          title("Produtos com Baixo Stock"),
          header("Produto", "Stock Atual", "Limite"),
          ...lowStockProducts.map((p) => [p.name, p.stock, p.lowStockThreshold]),
        ];
        break;
      default:
        filename = `relatorio-vendas-${today}.xlsx`;
        sheetName = "Vendas";
        rows = [
          title("Relatório de Vendas"),
          ["Período", periodLabel],
          ["Cliente", clientLabel],
          ["Total de Vendas (MT)", salesData.total],
          ["Número de Vendas", salesData.count],
          ["Ticket Médio (MT)", salesData.avgTicket],
          [],
          header("Data", "Cliente", "Total (MT)"),
          ...[...paidInvoices]
            .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
            .map((inv) => [new Date(inv.createdAt).toLocaleDateString("pt-PT"), inv.clientName, inv.total]),
          total("TOTAL", "", salesData.total),
        ];
    }

    try {
      await downloadXlsx(filename, sheetName, rows);
      toast({ title: "Relatório Exportado", description: `Ficheiro ${filename} descarregado.` });
    } catch (error) {
      console.error(error);
      toast({ title: "Erro ao exportar", description: "Não foi possível gerar o ficheiro Excel.", variant: "destructive" });
    }
  };

  const handleDownloadPdf = async () => {
    if (!pageRef.current) return;
    setExportingPdf(true);
    try {
      const tabName: Record<string, string> = { sales: "vendas", inventory: "inventario", clients: "clientes", monthly: "mensal" };
      const filename = `relatorio-${tabName[reportType] ?? reportType}-${new Date().toISOString().slice(0, 10)}.pdf`;
      await downloadElementAsPdf(pageRef.current, filename);
      toast({ title: "PDF Descarregado", description: `Ficheiro ${filename} descarregado.` });
    } catch (error) {
      console.error(error);
      toast({ title: "Erro ao gerar PDF", description: "Não foi possível capturar a página.", variant: "destructive" });
    } finally {
      setExportingPdf(false);
    }
  };

  const chartTooltipStyle = {
    backgroundColor: "hsl(var(--card))",
    border: "1px solid hsl(var(--border))",
    borderRadius: "0.5rem",
    fontSize: "0.875rem",
  };

  return (
    <Layout>
      <div ref={pageRef} className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold text-foreground">Relatórios</h1>
            <p className="text-muted-foreground">Análise de desempenho e estatísticas do negócio</p>
          </div>
          <div className="flex gap-2" data-export-ignore>
            <Button variant="outline" onClick={handleDownloadPdf} disabled={exportingPdf}>
              {exportingPdf ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <FileDown className="h-4 w-4 mr-2" />}
              Baixar PDF
            </Button>
            <Button onClick={handleExportReport}>
              <Download className="h-4 w-4 mr-2" />
              Exportar
            </Button>
          </div>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Filtros</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-4">
            <div className="flex-1 min-w-48">
              <Label>Período</Label>
              <Select value={dateRange} onValueChange={setDateRange}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="7">Últimos 7 dias</SelectItem>
                  <SelectItem value="30">Últimos 30 dias</SelectItem>
                  <SelectItem value="90">Últimos 3 meses</SelectItem>
                  <SelectItem value="365">Último ano</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex-1 min-w-48">
              <Label>Cliente</Label>
              <Select value={clientFilter} onValueChange={setClientFilter}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todos os Clientes</SelectItem>
                  {clients.map((client) => (
                    <SelectItem key={client.id} value={client.id}>
                      {client.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </CardContent>
        </Card>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <Card><CardContent className="pt-6"><div className="flex items-center space-x-2"><DollarSign className="h-5 w-5 text-success" /><div><p className="text-2xl font-bold">{formatCurrency(salesData.total)}</p><p className="text-sm text-muted-foreground">Vendas Total</p></div></div></CardContent></Card>
          <Card><CardContent className="pt-6"><div className="flex items-center space-x-2"><FileText className="h-5 w-5 text-primary" /><div><p className="text-2xl font-bold">{salesData.count}</p><p className="text-sm text-muted-foreground">Faturas Pagas</p></div></div></CardContent></Card>
          <Card><CardContent className="pt-6"><div className="flex items-center space-x-2"><Users className="h-5 w-5 text-info" /><div><p className="text-2xl font-bold">{clientsData.total}</p><p className="text-sm text-muted-foreground">Clientes</p></div></div></CardContent></Card>
          <Card><CardContent className="pt-6"><div className="flex items-center space-x-2"><Package className="h-5 w-5 text-warning" /><div><p className="text-2xl font-bold">{stockData.lowStock}</p><p className="text-sm text-muted-foreground">Stock Baixo</p></div></div></CardContent></Card>
        </div>

        <Tabs value={reportType} onValueChange={setReportType}>
          <TabsList>
            <TabsTrigger value="sales">Vendas</TabsTrigger>
            <TabsTrigger value="inventory">Inventário</TabsTrigger>
            <TabsTrigger value="clients">Clientes</TabsTrigger>
            <TabsTrigger value="monthly">Mensal</TabsTrigger>
          </TabsList>

          <TabsContent value="sales">
            <Card>
              <CardHeader><CardTitle>Vendas por Dia</CardTitle></CardHeader>
              <CardContent>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={salesByDay} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} className="stroke-border" />
                      <XAxis dataKey="label" tick={{ fontSize: 12 }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 12 }} axisLine={false} tickLine={false} width={40} />
                      <Tooltip
                        formatter={(value: number) => [formatCurrency(value), "Vendas"]}
                        contentStyle={chartTooltipStyle}
                      />
                      <Bar dataKey="total" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                  {salesByDay.length === 0 && (
                    <p className="text-center text-sm text-muted-foreground -mt-40">
                      Sem vendas pagas no período selecionado
                    </p>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-4 mt-4">
                  <div className="text-center p-4 bg-muted/20 rounded-lg"><p className="text-lg font-semibold">{formatCurrency(salesData.total)}</p><p className="text-sm text-muted-foreground">Total de Vendas</p></div>
                  <div className="text-center p-4 bg-muted/20 rounded-lg"><p className="text-lg font-semibold">{salesData.count}</p><p className="text-sm text-muted-foreground">Número de Vendas</p></div>
                  <div className="text-center p-4 bg-muted/20 rounded-lg"><p className="text-lg font-semibold">{formatCurrency(salesData.avgTicket)}</p><p className="text-sm text-muted-foreground">Ticket Médio</p></div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="inventory">
            <Card>
              <CardHeader><CardTitle>Valor em Stock por Produto (Top 10)</CardTitle></CardHeader>
              <CardContent>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={stockRows} layout="vertical" margin={{ top: 8, right: 16, left: 8, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" horizontal={false} className="stroke-border" />
                      <XAxis type="number" tick={{ fontSize: 12 }} axisLine={false} tickLine={false} />
                      <YAxis
                        type="category"
                        dataKey="name"
                        tick={{ fontSize: 11 }}
                        width={110}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        formatter={(value: number) => [formatCurrency(value), "Valor em stock"]}
                        contentStyle={chartTooltipStyle}
                      />
                      <Bar dataKey="stockValue" radius={[0, 4, 4, 0]}>
                        {stockRows.map((row, index) => (
                          <Cell key={index} fill={STATUS_COLOR[row.status]} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <div className="grid grid-cols-3 gap-4 mt-4">
                  <div className="text-center p-4 bg-muted/20 rounded-lg"><p className="text-lg font-semibold">{stockData.totalProducts}</p><p className="text-sm text-muted-foreground">Total de Produtos</p></div>
                  <div className="text-center p-4 bg-muted/20 rounded-lg"><p className="text-lg font-semibold">{stockData.lowStock}</p><p className="text-sm text-muted-foreground">Stock Baixo</p></div>
                  <div className="text-center p-4 bg-muted/20 rounded-lg"><p className="text-lg font-semibold">{formatCurrency(stockData.totalValue)}</p><p className="text-sm text-muted-foreground">Valor Total</p></div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="clients" className="space-y-4">
            <Card>
              <CardHeader><CardTitle>Faturado por Cliente (Top 8)</CardTitle></CardHeader>
              <CardContent>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={topClientsChart} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} className="stroke-border" />
                      <XAxis dataKey="label" tick={{ fontSize: 11 }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 12 }} axisLine={false} tickLine={false} width={40} />
                      <Tooltip
                        formatter={(value: number) => [formatCurrency(value), "Faturado"]}
                        contentStyle={chartTooltipStyle}
                      />
                      <Bar dataKey="total" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                  {topClientsChart.length === 0 && (
                    <p className="text-center text-sm text-muted-foreground -mt-40">
                      Sem faturas no período selecionado
                    </p>
                  )}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle>Vendas, Faturas e Recibos por Cliente</CardTitle></CardHeader>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Cliente</TableHead>
                      <TableHead>Nº Faturas</TableHead>
                      <TableHead>Total Faturado</TableHead>
                      <TableHead>Total Recebido</TableHead>
                      <TableHead>Saldo em Aberto</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {clientBreakdown.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={5} className="text-center py-8 text-muted-foreground">
                          Nenhum dado para o período/cliente selecionado
                        </TableCell>
                      </TableRow>
                    ) : (
                      clientBreakdownPage.map((row) => (
                        <TableRow key={row.clientId}>
                          <TableCell className="font-medium">{row.clientName}</TableCell>
                          <TableCell>{row.invoiceCount}</TableCell>
                          <TableCell>{formatCurrency(row.totalInvoiced)}</TableCell>
                          <TableCell className="text-success">{formatCurrency(row.totalReceived)}</TableCell>
                          <TableCell className={row.balance > 0.01 ? "text-warning" : ""}>
                            {formatCurrency(row.balance)}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
                <TablePagination
                  page={clientPage}
                  totalPages={clientTotalPages}
                  pageSize={clientPageSize}
                  totalItems={clientTotalItems}
                  onPageChange={setClientPage}
                  onPageSizeChange={setClientPageSize}
                />
              </CardContent>
            </Card>

            <div className="grid grid-cols-3 gap-4">
              <div className="text-center p-4 bg-muted/20 rounded-lg"><p className="text-lg font-semibold">{clientsData.total}</p><p className="text-sm text-muted-foreground">Total de Clientes</p></div>
              <div className="text-center p-4 bg-muted/20 rounded-lg"><p className="text-lg font-semibold">{clientsData.activeMonth}</p><p className="text-sm text-muted-foreground">Clientes Ativos</p></div>
              <div className="text-center p-4 bg-muted/20 rounded-lg"><p className="text-lg font-semibold">{clientsData.newMonth}</p><p className="text-sm text-muted-foreground">Novos este Mês</p></div>
            </div>
          </TabsContent>

          <TabsContent value="monthly" className="space-y-4">
            <Card>
              <CardHeader><CardTitle>Relatório Mensal</CardTitle></CardHeader>
              <CardContent className="space-y-6">
                <div className="max-w-48">
                  <Label>Mês</Label>
                  <Input
                    type="month"
                    value={selectedMonth}
                    onChange={(e) => setSelectedMonth(e.target.value)}
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <Card>
                    <CardContent className="pt-6">
                      <div className="flex items-center space-x-2">
                        <DollarSign className="h-5 w-5 text-success" />
                        <div>
                          <p className="text-2xl font-bold">{formatCurrency(monthlyReport.netTotal)}</p>
                          <p className="text-sm text-muted-foreground">Valor Líquido Total</p>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardContent className="pt-6">
                      <div className="flex items-center space-x-2">
                        <Receipt className="h-5 w-5 text-primary" />
                        <div>
                          <p className="text-2xl font-bold">{formatCurrency(monthlyReport.vatTotal)}</p>
                          <p className="text-sm text-muted-foreground">Valor do IVA Total</p>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardContent className="pt-6">
                      <div className="flex items-center space-x-2">
                        <FileText className="h-5 w-5 text-info" />
                        <div>
                          <p className="text-2xl font-bold">{monthlyReport.salesCount}</p>
                          <p className="text-sm text-muted-foreground">Quantidade de Vendas Feitas</p>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Card>
                    <CardHeader className="flex flex-row items-center gap-2">
                      <TrendingUp className="h-4 w-4 text-success" />
                      <CardTitle className="text-base">Produtos que Mais Saíram</CardTitle>
                    </CardHeader>
                    <CardContent className="p-0">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Produto</TableHead>
                            <TableHead className="text-right">Qtd Vendida</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {topProductsPage.length === 0 ? (
                            <TableRow>
                              <TableCell colSpan={2} className="text-center py-8 text-muted-foreground">
                                Sem vendas de produtos no mês selecionado
                              </TableCell>
                            </TableRow>
                          ) : (
                            topProductsPage.map((row) => (
                              <TableRow key={row.name}>
                                <TableCell className="font-medium">{row.name}</TableCell>
                                <TableCell className="text-right">{row.quantity}</TableCell>
                              </TableRow>
                            ))
                          )}
                        </TableBody>
                      </Table>
                      <TablePagination
                        page={topProductsPageNum}
                        totalPages={topProductsTotalPages}
                        pageSize={topProductsPageSize}
                        totalItems={topProductsTotalItems}
                        onPageChange={setTopProductsPage}
                        onPageSizeChange={setTopProductsPageSize}
                      />
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader className="flex flex-row items-center gap-2">
                      <AlertTriangle className="h-4 w-4 text-warning" />
                      <CardTitle className="text-base">Produtos com Baixo Stock</CardTitle>
                    </CardHeader>
                    <CardContent className="p-0">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Produto</TableHead>
                            <TableHead className="text-right">Stock Atual</TableHead>
                            <TableHead className="text-right">Limite</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {lowStockPage.length === 0 ? (
                            <TableRow>
                              <TableCell colSpan={3} className="text-center py-8 text-muted-foreground">
                                Nenhum produto com stock baixo
                              </TableCell>
                            </TableRow>
                          ) : (
                            lowStockPage.map((product) => (
                              <TableRow key={product.id}>
                                <TableCell className="font-medium">{product.name}</TableCell>
                                <TableCell className="text-right text-warning">{product.stock}</TableCell>
                                <TableCell className="text-right">{product.lowStockThreshold}</TableCell>
                              </TableRow>
                            ))
                          )}
                        </TableBody>
                      </Table>
                      <TablePagination
                        page={lowStockPageNum}
                        totalPages={lowStockTotalPages}
                        pageSize={lowStockPageSize}
                        totalItems={lowStockTotalItems}
                        onPageChange={setLowStockPage}
                        onPageSizeChange={setLowStockPageSize}
                      />
                    </CardContent>
                  </Card>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>
    </Layout>
  );
}
