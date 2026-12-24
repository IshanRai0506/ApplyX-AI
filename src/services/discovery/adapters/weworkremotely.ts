import { classifyJobLocation, parseSafeDate } from "@/lib/jobs/location-and-category";
import { isSafeHttpUrl } from "@/lib/utils";
import { isCancellationRequested } from "../http";
import {
  inferEmploymentType,
  inferExperienceLevel,
  stripHtml,
  type AdapterFetchContext,
  type AdapterResult,
  type JobSourceAdapter,
  type NormalizedJob,
} from "../types";

const WWR_RSS_URL = "https://weworkremotely.com/remote-jobs.rss";
const MAX_RSS_BYTES = 2 * 1024 * 1024; // 2 MB bounded feed size
const MAX_ITEMS = 60;

function extractTag(block: string, tag: string): string {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "i");
  const match = block.match(re);
  if (!match?.[1]) return "";
  const raw = match[1].trim();
  const cdata = raw.match(/^<!\[CDATA\[([\s\S]*?)\]\]>$/);
  return (cdata?.[1] ?? raw).trim();
}

export function parseWeWorkRemotelyRss(xml: string): NormalizedJob[] {
  const items = xml.match(/<item>[\s\S]*?<\/item>/gi) ?? [];
  const jobs: NormalizedJob[] = [];

  for (const block of items.slice(0, MAX_ITEMS)) {
    const rawTitle = stripHtml(extractTag(block, "title"));
    if (!rawTitle) continue;

    // WWR titles follow "Company: Job Title"
    const sepIdx = rawTitle.indexOf(":");
    const company = sepIdx > 0 ? rawTitle.slice(0, sepIdx).trim() : "Unknown Company";
    const title = sepIdx > 0 ? rawTitle.slice(sepIdx + 1).trim() : rawTitle;
    if (!title) continue;

    const region = stripHtml(extractTag(block, "region"));
    const rawLocation = region ? `Remote (${region})` : "Remote - Worldwide";
    const loc = classifyJobLocation(rawLocation, true);

    const link = extractTag(block, "link");
    const guid = extractTag(block, "guid");
    const appUrl = link && isSafeHttpUrl(link) ? link : null;
    const description = stripHtml(extractTag(block, "description")).slice(0, 8000);
    const postedAt = parseSafeDate(extractTag(block, "pubDate"));
    const sourceId = (guid || appUrl || `${company}:${title}`).slice(0, 200);

    jobs.push({
      title,
      company,
      country: loc.country,
      city: loc.city,
      location: rawLocation,
      workMode: "REMOTE",
      employmentType: inferEmploymentType(extractTag(block, "type"), title),
      experienceLevel: inferExperienceLevel(title, description),
      salaryRange: null,
      salaryMin: null,
      salaryMax: null,
      currency: null,
      requiredSkills: [],
      preferredSkills: [],
      skills: [],
      description,
      postedAt,
      expiresAt: null,
      applicationUrl: appUrl,
      atsPlatform: "EXTERNAL",
      source: "WEWORKREMOTELY",
      sourceId,
    });
  }

  return jobs;
}

export const weWorkRemotelyAdapter: JobSourceAdapter = {
  name: "WEWORKREMOTELY",
  async fetchJobs(): Promise<NormalizedJob[]> {
    const res = await this.fetchJobsWithMeta!();
    return res.jobs;
  },
  async fetchJobsWithMeta(context?: AdapterFetchContext): Promise<AdapterResult> {
    if (isCancellationRequested(context?.signal, context?.deadlineAt)) {
      return { jobs: [], status: "ERROR", error: "CANCELLED" };
    }

    const controller = new AbortController();
    const onExternalAbort = () => controller.abort();
    context?.signal?.addEventListener("abort", onExternalAbort, { once: true });

    const remainingMs =
      context?.deadlineAt !== undefined
        ? Math.max(1, Math.min(8_000, context.deadlineAt - Date.now()))
        : 8_000;
    const timer = setTimeout(() => controller.abort(), remainingMs);

    try {
      const response = await fetch(WWR_RSS_URL, {
        signal: controller.signal,
        headers: { Accept: "application/rss+xml, application/xml, text/xml" },
        cache: "no-store",
      });
      if (!response.ok) {
        return { jobs: [], status: "ERROR", error: `HTTP ${response.status}` };
      }
      const contentLength = Number(response.headers.get("content-length") || "0");
      if (contentLength > MAX_RSS_BYTES) {
        return { jobs: [], status: "ERROR", error: "INVALID_JSON" };
      }
      const xml = (await response.text()).slice(0, MAX_RSS_BYTES);
      const jobs = parseWeWorkRemotelyRss(xml);
      return { jobs, status: "OK" };
    } catch (err) {
      if (context?.signal?.aborted) {
        return { jobs: [], status: "ERROR", error: "CANCELLED" };
      }
      if (err instanceof Error && err.name === "AbortError") {
        return { jobs: [], status: "ERROR", error: "TIMEOUT" };
      }
      return { jobs: [], status: "ERROR", error: "NETWORK" };
    } finally {
      clearTimeout(timer);
      context?.signal?.removeEventListener("abort", onExternalAbort);
    }
  },
};
