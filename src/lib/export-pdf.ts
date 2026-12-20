import { toPng } from "html-to-image";
import { jsPDF } from "jspdf";

/**
 * Captures an element as an image and saves it as an A4 PDF, splitting it
 * across as many pages as needed. Elements marked with `data-export-ignore`
 * (e.g. the export buttons themselves) are left out of the capture.
 */
export async function downloadElementAsPdf(element: HTMLElement, filename: string): Promise<void> {
  const background = getComputedStyle(document.body).backgroundColor || "#ffffff";
  const dataUrl = await toPng(element, {
    pixelRatio: 2,
    backgroundColor: background,
    filter: (node) => !(node instanceof HTMLElement && node.dataset.exportIgnore !== undefined),
  });

  const image = new Image();
  image.src = dataUrl;
  await image.decode();

  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const margin = 8;
  const pageWidth = pdf.internal.pageSize.getWidth() - margin * 2;
  const pageHeight = pdf.internal.pageSize.getHeight() - margin * 2;
  const imageHeight = (image.height * pageWidth) / image.width;

  // Draw the same tall image on each page, shifted up by one page height each time.
  for (let offset = 0; offset < imageHeight; offset += pageHeight) {
    if (offset > 0) pdf.addPage();
    pdf.addImage(dataUrl, "PNG", margin, margin - offset, pageWidth, imageHeight);
    // Mask the top/bottom margins so the shifted image doesn't bleed into them.
    pdf.setFillColor(255, 255, 255);
    pdf.rect(0, 0, pdf.internal.pageSize.getWidth(), margin, "F");
    pdf.rect(0, margin + pageHeight, pdf.internal.pageSize.getWidth(), margin, "F");
  }

  pdf.save(filename);
}
