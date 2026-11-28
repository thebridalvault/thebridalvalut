/* pdfkit ships no types; src/server/invoice-pdf.ts only constructs a document and hands it to @react-pdf/render. */
declare module 'pdfkit' {
  const PDFDocument: new (options?: Record<string, unknown>) => unknown;
  export default PDFDocument;
}
