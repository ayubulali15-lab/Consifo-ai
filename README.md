# Consifo AI

Consifo AI is a Next.js App Router + TypeScript + Firebase customer workspace. It includes customer-scoped business records, an evidence-based website technical SEO audit, Google PageSpeed checks, and an optional AI explanation service.

## Local setup

1. Install the project dependencies with `npm ci`.
2. Copy `.env.example` to `.env.local` and fill the Firebase Web App values and `FIREBASE_PROJECT_ID` from the existing Consifo AI Firebase project. Never commit `.env.local`.
3. Run `npm run dev` and open `http://localhost:3000`.
4. Run `npm test`, `npm run lint`, and `npm run build` for local checks.

Firebase Admin uses Application Default Credentials and requires `FIREBASE_PROJECT_ID`. In Firebase App Hosting, configure that project ID and grant the runtime service identity only the Firebase/Firestore permissions the app requires. Do not add a service-account private key to the client or repository.

## Website SEO audit

- A verified customer session is required. Business and report reads are scoped to the UID from the verified HTTP-only session cookie.
- The crawler checks at most 20 pages on the submitted website, observes robots.txt and a minimum one-second delay, and records response errors and incomplete scans.
- The crawl blocks non-public DNS/IP targets, unsafe protocols, cross-site redirects, and oversized or slow responses.
- Findings are based on fetched HTML and HTTP responses. The deterministic score is a Consifo technical-check score, not a Google score or ranking prediction. Unknown checks remain untested.
- Monthly usage is four completed audits per customer in the UTC calendar month. Failed and incomplete runs do not count. Firestore transactions enforce the cap.
- PageSpeed mobile and desktop data is requested from Google's PageSpeed Insights API. If the API returns an error or no data, the report says unavailable. `PAGESPEED_API_KEY` is optional; configure it server-side if required for adequate quota.
- Reports include a browser print action for saving as PDF.

## Optional Gemini explanations

AI is disabled until the server has `GEMINI_API_KEY` and `GEMINI_PAID_SERVICE_CONFIRMED=true`. That confirmation means the project owner reviewed and accepts the provider's paid service terms. Keep the key in Firebase App Hosting Secret Manager in production. No Gemini call is made by default.

The model is selected with `GEMINI_MODEL`. Set `GEMINI_INPUT_PRICE_PER_MILLION_USD` and `GEMINI_OUTPUT_PRICE_PER_MILLION_USD` to the current rates for that exact model to store a cost estimate. AI output is constrained to collected findings; technical results remain if AI is unavailable.

Google Search Console, Google Business Profile private performance, local rankings, and competitor providers are not connected by this phase. The app does not fabricate those results.

## Firestore data and access

Customer records use `/users/{uid}/businesses/{businessId}`, `/users/{uid}/auditReports/{auditId}`, and `/users/{uid}/auditUsage/{UTC-YYYY-MM}`. Admin SDK writes happen only after server-side session verification. Firestore client rules deny client writes to reports and usage and prevent cross-customer reads.

## Deployment

This change does not deploy anything. Configure required runtime secrets and service identity permissions in Firebase App Hosting before a separately approved deployment.
