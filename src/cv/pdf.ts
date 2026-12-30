import { chromium } from "playwright";

export async function htmlToPdf(html: string): Promise<{ pdf: Buffer; pages: number }> {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent(html);
    // Tagged PDFs keep headings and reading order for applicant tracking systems.
    const pdf = await page.pdf({ preferCSSPageSize: true, tagged: true });
    const pages = pdf.toString("latin1").match(/\/Type\s*\/Page(?![A-Za-z])/g)?.length ?? 0;
    return { pdf, pages };
  } finally {
    await browser.close();
  }
}
