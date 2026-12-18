import { classifyJobLocation, parseSafeDate } from "@/lib/jobs/location-and-category";
import { isSafeHttpUrl } from "@/lib/utils";
import {
  inferEmploymentType,
  inferExperienceLevel,
  stripHtml,
  type JobSourceAdapter,
  type NormalizedJob,
} from "../types";

interface GreenhouseJob {
  id: number;
  title: string;
  updated_at: string;
  absolute_url: string;
  location?: { name?: string };
  content?: string;
}

interface LeverPosting {
  id: string;
  text: string;
  hostedUrl: string;
  createdAt: number;
  categories?: { location?: string; commitment?: string };
  descriptionPlain?: string;
  description?: string;
}

function getBoardTokens(envVar: string | undefined): string[] {
  if (!envVar) return [];
  return envVar
    .split(",")
    .map((s) => s.trim())
    .filter((s) => /^[a-zA-Z0-9_-]+$/.test(s));
}

export const greenhouseAdapter: JobSourceAdapter = {
  name: "GREENHOUSE",
  async fetchJobs(): Promise<NormalizedJob[]> {
    const boards = getBoardTokens(process.env.GREENHOUSE_BOARDS);
    if (boards.length === 0) return [];

    const results: NormalizedJob[] = [];
    for (const board of boards.slice(0, 10)) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10_000);
      try {
        const res = await fetch(
          `https://boards-api.greenhouse.io/v1/boards/${board}/jobs?content=true`,
          { signal: controller.signal, cache: "no-store" }
        );
        if (!res.ok) continue;
        const data = (await res.json()) as { jobs?: GreenhouseJob[] };
        for (const j of (data.jobs ?? []).slice(0, 20)) {
          if (!isSafeHttpUrl(j.absolute_url)) continue;
          const desc = stripHtml(j.content || j.title);
          const loc = j.location?.name || null;
          const locInfo = classifyJobLocation(loc, Boolean(loc?.toLowerCase().includes("remote")));
          results.push({
            title: j.title.trim(),
            company: board,
            country: locInfo.country,
            city: locInfo.city,
            location: loc,
            workMode: loc?.toLowerCase().includes("remote") ? "REMOTE" : null,
            employmentType: inferEmploymentType(undefined, j.title),
            experienceLevel: inferExperienceLevel(j.title, desc),
            salaryRange: null,
            salaryMin: null,
            salaryMax: null,
            currency: null,
            requiredSkills: [],
            preferredSkills: [],
            skills: [],
            description: desc.slice(0, 15000),
            postedAt: parseSafeDate(j.updated_at),
            expiresAt: null,
            applicationUrl: j.absolute_url,
            atsPlatform: "GREENHOUSE",
            source: "GREENHOUSE",
            sourceId: `${board}:${j.id}`,
          });
        }
      } finally {
        clearTimeout(timer);
      }
    }
    return results;
  },
};

export const leverAdapter: JobSourceAdapter = {
  name: "LEVER",
  async fetchJobs(): Promise<NormalizedJob[]> {
    const boards = getBoardTokens(process.env.LEVER_BOARDS);
    if (boards.length === 0) return [];

    const results: NormalizedJob[] = [];
    for (const company of boards.slice(0, 10)) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10_000);
      try {
        const res = await fetch(`https://api.lever.co/v0/postings/${company}?mode=json`, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!res.ok) continue;
        const list = (await res.json()) as LeverPosting[];
        for (const j of (Array.isArray(list) ? list : []).slice(0, 20)) {
          if (!isSafeHttpUrl(j.hostedUrl)) continue;
          const desc = stripHtml(j.descriptionPlain || j.description || j.text);
          const loc = j.categories?.location || null;
          const locInfo = classifyJobLocation(loc, Boolean(loc?.toLowerCase().includes("remote")));
          results.push({
            title: j.text.trim(),
            company,
            country: locInfo.country,
            city: locInfo.city,
            location: loc,
            workMode: loc?.toLowerCase().includes("remote") ? "REMOTE" : null,
            employmentType: inferEmploymentType(j.categories?.commitment, j.text),
            experienceLevel: inferExperienceLevel(j.text, desc),
            salaryRange: null,
            salaryMin: null,
            salaryMax: null,
            currency: null,
            requiredSkills: [],
            preferredSkills: [],
            skills: [],
            description: desc.slice(0, 15000),
            postedAt: j.createdAt ? new Date(j.createdAt) : new Date(),
            expiresAt: null,
            applicationUrl: j.hostedUrl,
            atsPlatform: "LEVER",
            source: "LEVER",
            sourceId: `${company}:${j.id}`,
          });
        }
      } finally {
        clearTimeout(timer);
      }
    }
    return results;
  },
};

interface AshbyJob {
  id: string;
  title: string;
  location?: string;
  isRemote?: boolean;
  employmentType?: string;
  publishedDate?: string;
  jobUrl?: string;
  applyUrl?: string;
  descriptionPlain?: string;
  descriptionHtml?: string;
}

export const ashbyAdapter: JobSourceAdapter = {
  name: "ASHBY",
  async fetchJobs(): Promise<NormalizedJob[]> {
    const boards = getBoardTokens(process.env.ASHBY_BOARDS);
    if (boards.length === 0) return [];

    const results: NormalizedJob[] = [];
    for (const board of boards.slice(0, 10)) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10_000);
      try {
        const res = await fetch(
          `https://api.ashbyhq.com/posting-api/job-board/${board}?includeCompensation=true`,
          { signal: controller.signal, cache: "no-store" }
        );
        if (!res.ok) continue;
        const data = (await res.json()) as { jobs?: AshbyJob[] };
        for (const j of (data.jobs ?? []).slice(0, 20)) {
          const url = isSafeHttpUrl(j.applyUrl) ? j.applyUrl! : isSafeHttpUrl(j.jobUrl) ? j.jobUrl! : null;
          if (!url) continue;
          const desc = stripHtml(j.descriptionPlain || j.descriptionHtml || j.title);
          const loc = j.location || null;
          const locInfo = classifyJobLocation(loc, Boolean(j.isRemote || loc?.toLowerCase().includes("remote")));
          results.push({
            title: j.title.trim(),
            company: board,
            country: locInfo.country,
            city: locInfo.city,
            location: loc,
            workMode: j.isRemote || loc?.toLowerCase().includes("remote") ? "REMOTE" : null,
            employmentType: inferEmploymentType(j.employmentType, j.title),
            experienceLevel: inferExperienceLevel(j.title, desc),
            salaryRange: null,
            salaryMin: null,
            salaryMax: null,
            currency: null,
            requiredSkills: [],
            preferredSkills: [],
            skills: [],
            description: desc.slice(0, 15000),
            postedAt: j.publishedDate ? new Date(j.publishedDate) : new Date(),
            expiresAt: null,
            applicationUrl: url,
            atsPlatform: "ASHBY",
            source: "ASHBY",
            sourceId: `${board}:${j.id}`,
          });
        }
      } finally {
        clearTimeout(timer);
      }
    }
    return results;
  },
};

interface WorkableJob {
  shortcode: string;
  title: string;
  url: string;
  application_url?: string;
  country?: string;
  city?: string;
  telecommuting?: boolean;
  employment_type?: string;
  published_on?: string;
  description?: string;
}

export const workableAdapter: JobSourceAdapter = {
  name: "WORKABLE",
  async fetchJobs(): Promise<NormalizedJob[]> {
    const accounts = getBoardTokens(process.env.WORKABLE_BOARDS);
    if (accounts.length === 0) return [];

    const results: NormalizedJob[] = [];
    for (const account of accounts.slice(0, 10)) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10_000);
      try {
        const res = await fetch(
          `https://apply.workable.com/api/v1/widget/accounts/${account}`,
          { signal: controller.signal, cache: "no-store" }
        );
        if (!res.ok) continue;
        const data = (await res.json()) as { jobs?: WorkableJob[] };
        for (const j of (data.jobs ?? []).slice(0, 20)) {
          const url = isSafeHttpUrl(j.application_url) ? j.application_url! : isSafeHttpUrl(j.url) ? j.url! : null;
          if (!url) continue;
          const desc = stripHtml(j.description || j.title);
          const loc = [j.city, j.country].filter(Boolean).join(", ") || null;
          const locInfo = classifyJobLocation(loc, Boolean(j.telecommuting));
          results.push({
            title: j.title.trim(),
            company: account,
            country: locInfo.country ?? (j.country || null),
            city: locInfo.city ?? (j.city || null),
            location: loc,
            workMode: j.telecommuting ? "REMOTE" : null,
            employmentType: inferEmploymentType(j.employment_type, j.title),
            experienceLevel: inferExperienceLevel(j.title, desc),
            salaryRange: null,
            salaryMin: null,
            salaryMax: null,
            currency: null,
            requiredSkills: [],
            preferredSkills: [],
            skills: [],
            description: desc.slice(0, 15000),
            postedAt: j.published_on ? new Date(j.published_on) : new Date(),
            expiresAt: null,
            applicationUrl: url,
            atsPlatform: "WORKABLE",
            source: "WORKABLE",
            sourceId: `${account}:${j.shortcode}`,
          });
        }
      } finally {
        clearTimeout(timer);
      }
    }
    return results;
  },
};

interface SmartRecruitersPosting {
  id: string;
  name: string;
  releasedDate?: string;
  ref?: string;
  location?: { city?: string; country?: string; remote?: boolean };
  typeOfEmployment?: { label?: string };
  experienceLevel?: { label?: string };
}

export const smartRecruitersAdapter: JobSourceAdapter = {
  name: "SMARTRECRUITERS",
  async fetchJobs(): Promise<NormalizedJob[]> {
    const companies = getBoardTokens(process.env.SMARTRECRUITERS_BOARDS);
    if (companies.length === 0) return [];

    const results: NormalizedJob[] = [];
    for (const company of companies.slice(0, 10)) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10_000);
      try {
        const res = await fetch(
          `https://api.smartrecruiters.com/v1/companies/${company}/postings?limit=20`,
          { signal: controller.signal, cache: "no-store" }
        );
        if (!res.ok) continue;
        const data = (await res.json()) as { content?: SmartRecruitersPosting[] };
        for (const j of (data.content ?? []).slice(0, 20)) {
          const url = `https://jobs.smartrecruiters.com/${company}/${j.id}`;
          const loc = [j.location?.city, j.location?.country].filter(Boolean).join(", ") || null;
          const locInfo = classifyJobLocation(loc, Boolean(j.location?.remote));
          results.push({
            title: j.name.trim(),
            company,
            country: locInfo.country ?? (j.location?.country || null),
            city: locInfo.city ?? (j.location?.city || null),
            location: loc,
            workMode: j.location?.remote ? "REMOTE" : null,
            employmentType: inferEmploymentType(j.typeOfEmployment?.label, j.name),
            experienceLevel: inferExperienceLevel(j.name, j.experienceLevel?.label ?? ""),
            salaryRange: null,
            salaryMin: null,
            salaryMax: null,
            currency: null,
            requiredSkills: [],
            preferredSkills: [],
            skills: [],
            description: `${j.name} at ${company}${loc ? ` (${loc})` : ""}`,
            postedAt: j.releasedDate ? new Date(j.releasedDate) : new Date(),
            expiresAt: null,
            applicationUrl: url,
            atsPlatform: "SMARTRECRUITERS",
            source: "SMARTRECRUITERS",
            sourceId: `${company}:${j.id}`,
          });
        }
      } finally {
        clearTimeout(timer);
      }
    }
    return results;
  },
};
