/**
 * Safe, idempotent backfill script for public.jobs discovery filter columns:
 *   remoteScope, jobCategory, isTechRole, indiaEligibilityTier, experienceBuckets
 *
 * SAFETY:
 *   - DRY-RUN by default. Pass `--apply` explicitly to write updates.
 *   - Requires DATABASE_URL or DIRECT_URL in the environment (never reads .env.local).
 *   - Uses keyset pagination in batches of 100 rows.
 *   - Never prints credentials or connection strings.
 */
import { PrismaClient } from "@prisma/client";

const APPLY = process.argv.includes("--apply");
const BATCH_SIZE = 100;

if (!process.env.DIRECT_URL && !process.env.DATABASE_URL) {
  console.error("Set DIRECT_URL or DATABASE_URL explicitly before running this script.");
  process.exit(1);
}

const CITY_ALIASES = [
  [/\b(bengaluru|bangalore)\b/i, "Bengaluru"],
  [/\bhyderabad\b/i, "Hyderabad"],
  [/\bpune\b/i, "Pune"],
  [/\bmumbai\b/i, "Mumbai"],
  [/\b(delhi\s*ncr|new\s*delhi|delhi)\b/i, "Delhi NCR"],
  [/\bchennai\b/i, "Chennai"],
  [/\bnoida\b/i, "Noida"],
  [/\b(gurugram|gurgaon)\b/i, "Gurugram"],
  [/\bkolkata\b/i, "Kolkata"],
  [/\bindore\b/i, "Indore"],
  [/\bbhopal\b/i, "Bhopal"],
];

const COUNTRY_ALIASES = [
  [/\bindia\b/i, "India"],
  [/\b(usa|u\.s\.a\.|united states|us only|north america)\b/i, "USA"],
  [/\b(uk|u\.k\.|united kingdom|england|london)\b/i, "UK"],
  [/\bcanada\b/i, "Canada"],
  [/\bgermany\b|\bberlin\b|\bmunich\b/i, "Germany"],
  [/\bnetherlands\b|\bamsterdam\b/i, "Netherlands"],
  [/\bsingapore\b/i, "Singapore"],
  [/\baustralia\b|\bsydney\b|\bmelbourne\b/i, "Australia"],
  [/\b(uae|united arab emirates|dubai|abu dhabi)\b/i, "UAE"],
];

const REGION_ALIASES = [
  [/\b(emea|europe|eu\s*only|european\s*union)\b/i, "EMEA"],
  [/\b(apac|asia[- ]?pacific)\b/i, "APAC"],
  [/\b(latam|latin\s*america)\b/i, "LATAM"],
  [/\b(north\s*america|us\/canada|usa\/canada|americas)\b/i, "North America"],
];

function classifyLocation(rawLocation, isRemoteHint) {
  const text = (rawLocation ?? "").trim();
  const lower = text.toLowerCase();
  const isRemote = isRemoteHint || /\bremote\b|\banywhere\b|\bdistributed\b/i.test(text);

  let city = null;
  for (const [pattern, canonical] of CITY_ALIASES) {
    if (pattern.test(text)) { city = canonical; break; }
  }
  let country = city || /\bindia\b/i.test(text) ? "India" : null;
  let region = null;
  if (!country) {
    for (const [pattern, canonical] of REGION_ALIASES) {
      if (pattern.test(text)) { region = canonical; break; }
    }
  }
  if (!country && !region) {
    for (const [pattern, canonical] of COUNTRY_ALIASES) {
      if (pattern.test(text)) { country = canonical; break; }
    }
  }
  if (/\b(worldwide|global|anywhere|remote\s*[-–—]?\s*anywhere|international)\b/i.test(lower) && !country && !region) {
    return { country: "Worldwide", remoteScope: "WORLDWIDE" };
  }
  if (isRemote && country === "India") return { country: "India", remoteScope: "INDIA_REMOTE" };
  if (isRemote && (country || region)) return { country: country ?? region, remoteScope: "COUNTRY_RESTRICTED" };
  if (isRemote && !country && !region) return { country: null, remoteScope: "REMOTE_UNKNOWN" };
  return { country: country ?? region, remoteScope: "ONSITE_OR_HYBRID" };
}

function inferCategory(title, description, employmentType) {
  const t = (title ?? "").toLowerCase();
  if (employmentType === "INTERNSHIP" || /\bintern\b|\binternship\b/.test(t)) return "INTERNSHIPS";
  if (employmentType === "GRADUATE" || /\bgraduate\b|\bnew grad\b|\bfresher\b/.test(t)) return "GRADUATE";
  if (/\b(ai|ml|machine learning|deep learning|llm|nlp|computer vision)\b/.test(t)) return "AI_ML";
  if (/\bdata scientist\b|\bdata science\b/.test(t)) return "DATA_SCIENCE";
  if (/\bdata engineer\b|\betl\b|\bspark\b|\bdatabricks\b/.test(t)) return "DATA_ENGINEERING";
  if (/\b(security|cybersecurity|infosec|appsec|soc analyst)\b/.test(t)) return "CYBERSECURITY";
  if (/\b(devops|sre|site reliability|cloud engineer|kubernetes|platform engineer)\b/.test(t)) return "CLOUD_DEVOPS";
  if (/\b(ios|android|react native|flutter|mobile)\b/.test(t)) return "MOBILE";
  if (/\b(frontend|front-end|ui developer|react developer)\b/.test(t)) return "FRONTEND";
  if (/\b(backend|back-end|api engineer|server engineer)\b/.test(t)) return "BACKEND";
  if (/\b(full[- ]?stack)\b/.test(t)) return "FULL_STACK";
  if (/\b(product manager|product lead|apm)\b/.test(t)) return "PRODUCT_MANAGEMENT";
  if (/\b(ui\/ux|ux designer|product designer|ui designer)\b/.test(t)) return "UI_UX";
  if (/\b(business analyst|data analyst|analytics)\b/.test(t)) return "BUSINESS_ANALYTICS";
  if (/\b(qa|quality assurance|sdet|test engineer|automation test)\b/.test(t)) return "QA_TESTING";
  return "SOFTWARE_ENGINEERING";
}

function isTech(title) {
  const t = (title ?? "").toLowerCase();
  const nonTech = /\b(account executive|sales representative|business development|bdr|sdr|recruiter|talent acquisition|hr generalist|telecaller|customer support|cold call|digital marketing|seo specialist)\b/.test(t);
  const hasTech = /\b(engineer|developer|software|data|devops|cloud|security|qa|sdet|product manager|designer|analyst|intern)\b/.test(t);
  return !(nonTech && !hasTech);
}

function computeBuckets(job) {
  const titleText = (job.title ?? "").toLowerCase();
  const text = `${job.title ?? ""} ${(job.description ?? "").slice(0, 800)}`.toLowerCase();
  const isSeniorOrLead = job.experienceLevel === "SENIOR" || job.experienceLevel === "LEAD";
  const isMidOrAbove = isSeniorOrLead || job.experienceLevel === "MID";
  const out = [];
  if (job.experienceLevel === "INTERN" || job.employmentType === "INTERNSHIP" || /\bintern(?:ship)?\b|\bco-?op\b/.test(titleText)) out.push("INTERNSHIP");
  if (!isMidOrAbove && (job.experienceLevel === "ENTRY" || job.experienceLevel === "INTERN" || job.employmentType === "INTERNSHIP" || job.employmentType === "GRADUATE" || /\b(fresher|new\s+grad|graduate\s+engineer\s+trainee|graduate\s+trainee|\(get\)|entry[- ]?level|0\s*years|0\s*[-–to]+\s*1\s*year|1\s*year\s*or\s*less)\b/.test(text))) out.push("FRESHER");
  if (!isMidOrAbove && (job.experienceLevel === "ENTRY" || job.experienceLevel === "INTERN" || job.employmentType === "INTERNSHIP" || job.employmentType === "GRADUATE" || /\b(0\s*[-–to]+\s*1\s*year|0\s*years|1\s*year\s*or\s*less|up\s*to\s*1\s*year)\b/.test(text))) out.push("0_1");
  if (!isSeniorOrLead && (job.experienceLevel === "ENTRY" || job.experienceLevel === "MID" || /\b(1\s*[-–to]+\s*2|0\s*[-–to]+\s*2|2\+?\s*years?)\b/.test(text))) out.push("1_2");
  if (job.experienceLevel === "MID" || /\b(2\s*[-–to]+\s*3|3\+?\s*years?)\b/.test(text)) out.push("2_3");
  if (job.experienceLevel === "MID" || job.experienceLevel === "SENIOR" || /\b(3\s*[-–to]+\s*5|4\+?\s*years?)\b/.test(text)) out.push("3_5");
  if (job.experienceLevel === "SENIOR" || job.experienceLevel === "LEAD" || /\b([5-9]|1[0-9])\+?\s*years?\b/.test(text)) out.push("5_PLUS");
  return out;
}

const prisma = new PrismaClient({
  datasources: process.env.DIRECT_URL ? { db: { url: process.env.DIRECT_URL } } : undefined,
});

try {
  let cursor = undefined;
  let scanned = 0;
  let updated = 0;

  while (true) {
    const batch = await prisma.job.findMany({
      take: BATCH_SIZE,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
      orderBy: { id: "asc" },
      select: {
        id: true,
        title: true,
        description: true,
        location: true,
        country: true,
        workMode: true,
        employmentType: true,
        experienceLevel: true,
      },
    });
    if (batch.length === 0) break;

    for (const job of batch) {
      scanned++;
      const loc = classifyLocation(job.location || job.country, job.workMode === "REMOTE");
      const tier =
        loc.remoteScope === "ONSITE_OR_HYBRID" && loc.country === "India" ? 0
        : loc.remoteScope === "INDIA_REMOTE" ? 1
        : loc.remoteScope === "WORLDWIDE" ? 2
        : loc.remoteScope === "REMOTE_UNKNOWN" ? 3
        : 4;
      const data = {
        remoteScope: loc.remoteScope,
        jobCategory: inferCategory(job.title, job.description, job.employmentType),
        isTechRole: isTech(job.title),
        indiaEligibilityTier: tier,
        experienceBuckets: computeBuckets(job),
      };
      if (APPLY) {
        await prisma.job.update({ where: { id: job.id }, data });
      }
      updated++;
    }

    cursor = batch[batch.length - 1].id;
  }

  console.log(
    JSON.stringify({ mode: APPLY ? "APPLY" : "DRY_RUN", scanned, preparedUpdates: updated })
  );
} finally {
  await prisma.$disconnect();
}
