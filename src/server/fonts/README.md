# PDF fonts

`Geist-Regular.ttf`: Geist by Vercel, licensed under the SIL Open Font License 1.1
(https://github.com/vercel/geist-font, https://openfontlicense.org). Copied from the copy Next.js
ships in `next/dist/compiled/@vercel/og/`. It covers Latin, the rupee sign (₹), euro, pound,
typographic quotes and dashes, which the built-in PDF fonts (WinAnsi) do not.

Used by `src/server/invoice-pdf.ts` (D-334). Vercel includes this folder in the serverless bundle
through `outputFileTracingIncludes` in `next.config.ts`.
