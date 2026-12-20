export type SheetCell = string | number | null | undefined;

/** A plain row, or a row with a style applied to every cell. */
export type SheetRow = SheetCell[] | { style: "title" | "header" | "total"; cells: SheetCell[] };

const MONEY_FORMAT = "#,##0.00";

function isMoneyLabel(value: SheetCell): boolean {
  return typeof value === "string" && value.includes("(MT)");
}

/**
 * Builds a real .xlsx file (numbers stay numbers, independent of the Excel locale) and downloads it.
 * Numeric cells are formatted as money when their column header, or the row's label, contains "(MT)".
 */
export async function downloadXlsx(filename: string, sheetName: string, rows: SheetRow[]): Promise<void> {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(sheetName.slice(0, 31));

  let currentHeader: SheetCell[] = [];
  const columnWidths: number[] = [];

  for (const row of rows) {
    const cells = Array.isArray(row) ? row : row.cells;
    const style = Array.isArray(row) ? undefined : row.style;
    if (style === "header") currentHeader = cells;
    if (style === "title") currentHeader = [];

    const excelRow = sheet.addRow(cells.map((c) => (c === null || c === undefined ? "" : c)));

    cells.forEach((value, index) => {
      const cell = excelRow.getCell(index + 1);
      if (typeof value === "number" && (isMoneyLabel(currentHeader[index]) || isMoneyLabel(cells[0]))) {
        cell.numFmt = MONEY_FORMAT;
      }
      if (style === "title") cell.font = { bold: true, size: 14 };
      if (style === "header") {
        cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F4E79" } };
      }
      if (style === "total") {
        cell.font = { bold: true };
        cell.border = { top: { style: "thin" } };
      }

      const length = typeof value === "number" ? value.toFixed(2).length + 4 : String(value ?? "").length;
      // Titles span visually across columns, so they shouldn't widen the first column.
      if (style !== "title") columnWidths[index] = Math.max(columnWidths[index] ?? 10, Math.min(length + 2, 60));
    });
  }

  columnWidths.forEach((width, index) => {
    sheet.getColumn(index + 1).width = width;
  });

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
