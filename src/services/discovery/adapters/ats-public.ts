import { classifyJobLocation, parseSafeDate } from "@/lib/jobs/location-and-category";
import { isSafeHttpUrl } from "@/lib/utils";
import { fetchJsonWithRetry, type HttpJsonResult } from "../http";
import {
  inferEmploymentType,
  inferExperienceLevel,
  stripHtml,
  type AdapterResult,
  type BoardDiagnostic,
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

interface SmartRecruitersPosting {
  id: string;
  name: string;
  releasedDate?: string;
  ref?: string;
  location?: { city?: string; country?: string; remote?: boolean };
  typeOfEmployment?: { label?: string };
  experienceLevel?: { label?: string };
}

function getBoardTokens(envVar: string | undefined): string[] {
  if (!envVar) return [];
  return envVar
    .split(",")
    .map((s) => s.trim())
    .filter((s) => /^[a-zA-Z0-9_-]+$/.test(s));
}

async function runAtsBoardAdapter<T>(
  boards: string[],
  fetchBoard: (board: string) => Promise<{
    res: HttpJsonResult<T>;
    map: (data: T) => NormalizedJob[];
  }>
): Promise<AdapterResult> {
  if (boards.length === 0) {
    return { jobs: [], status: "UNCONFIGURED" };
  }

  const targetBoards = boards.slice(0, 10);
  const jobs: NormalizedJob[] = [];
  const boardErrors: BoardDiagnostic[] = [];
  let succeededBoards = 0;

  for (const board of targetBoards) {
    try {
      const { res, map } = await fetchBoard(board);
      if (!res.ok) {
        boardErrors.push({
          board,
          kind: res.kind,
          status: res.status,
          message: res.message,
        });
        continue;
      }
      succeededBoards += 1;
      jobs.push(...map(res.data));
    } catch (err) {
      boardErrors.push({
        board,
        kind: "UNEXPECTED",
        message: err instanceof Error ? err.message : "Board processing failed",
      });
    }
  }

  if (boardErrors.length === 0) {
    return { jobs, status: "OK" };
  }

  const summary = boardErrors
    .slice(0, 3)
    .map((b) => `${b.board}: ${b.message}`)
    .join("; ");

  return {
    jobs,
    status: succeededBoards > 0 ? "PARTIAL" : "ERROR",
    boardErrors,
    error:
      boardErrors.length > 3
        ? `${summary} (+${boardErrors.length - 3} more)`
        : summary,
  };
}

export const greenhouseAdapter: JobSourceAdapter = {
  name: "GREENHOUSE",
  async fetchJobsWithMeta(): Promise<AdapterResult> {
    const boards = getBoardTokens(process.env.GREENHOUSE_BOARDS);
    return runAtsBoardAdapter<{ jobs?: GreenhouseJob[] }>(boards, async (board) => ({
      res: await fetchJsonWithRetry<{ jobs?: GreenhouseJob[] }>(
        `https://boards-api.greenhouse.io/v1/boards/${board}/jobs?content=true`
      ),
      map: (data) => {
        const list = Array.isArray(data?.jobs) ? data.jobs.slice(0, 20) : [];
        const out: NormalizedJob[] = [];
        for (const j of list) {
          if (!j?.id || !j?.title || !isSafeHttpUrl(j.absolute_url)) continue;
          const desc = stripHtml(j.content || j.title);
          const loc = j.location?.name || null;
          const locInfo = classifyJobLocation(loc, Boolean(loc?.toLowerCase().includes("remote")));
          out.push({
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
        return out;
      },
    }));
  },
  async fetchJobs(): Promise<NormalizedJob[]> {
    const res = await this.fetchJobsWithMeta!();
    if (res.status === "ERROR") throw new Error(res.error ?? "Greenhouse request failed");
    return res.jobs;
  },
};

export const leverAdapter: JobSourceAdapter = {
  name: "LEVER",
  async fetchJobsWithMeta(): Promise<AdapterResult> {
    const boards = getBoardTokens(process.env.LEVER_BOARDS);
    return runAtsBoardAdapter<LeverPosting[]>(boards, async (company) => ({
      res: await fetchJsonWithRetry<LeverPosting[]>(
        `https://api.lever.co/v0/postings/${company}?mode=json`
      ),
      map: (list) => {
        const items = Array.isArray(list) ? list.slice(0, 20) : [];
        const out: NormalizedJob[] = [];
        for (const j of items) {
          if (!j?.id || !j?.text || !isSafeHttpUrl(j.hostedUrl)) continue;
          const desc = stripHtml(j.descriptionPlain || j.description || j.text);
          const loc = j.categories?.location || null;
          const locInfo = classifyJobLocation(loc, Boolean(loc?.toLowerCase().includes("remote")));
          out.push({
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
        return out;
      },
    }));
  },
  async fetchJobs(): Promise<NormalizedJob[]> {
    const res = await this.fetchJobsWithMeta!();
    if (res.status === "ERROR") throw new Error(res.error ?? "Lever request failed");
    return res.jobs;
  },
};

export const ashbyAdapter: JobSourceAdapter = {
  name: "ASHBY",
  async fetchJobsWithMeta(): Promise<AdapterResult> {
    const boards = getBoardTokens(process.env.ASHBY_BOARDS);
    return runAtsBoardAdapter<{ jobs?: AshbyJob[] }>(boards, async (board) => ({
      res: await fetchJsonWithRetry<{ jobs?: AshbyJob[] }>(
        `https://api.ashbyhq.com/posting-api/job-board/${board}?includeCompensation=true`
      ),
      map: (data) => {
        const items = Array.isArray(data?.jobs) ? data.jobs.slice(0, 20) : [];
        const out: NormalizedJob[] = [];
        for (const j of items) {
          if (!j?.id || !j?.title) continue;
          const url = isSafeHttpUrl(j.applyUrl)
            ? j.applyUrl!
            : isSafeHttpUrl(j.jobUrl)
            ? j.jobUrl!
            : null;
          if (!url) continue;
          const desc = stripHtml(j.descriptionPlain || j.descriptionHtml || j.title);
          const loc = j.location || null;
          const locInfo = classifyJobLocation(
            loc,
            Boolean(j.isRemote || loc?.toLowerCase().includes("remote"))
          );
          out.push({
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
        return out;
      },
    }));
  },
  async fetchJobs(): Promise<NormalizedJob[]> {
    const res = await this.fetchJobsWithMeta!();
    if (res.status === "ERROR") throw new Error(res.error ?? "Ashby request failed");
    return res.jobs;
  },
};

export const workableAdapter: JobSourceAdapter = {
  name: "WORKABLE",
  async fetchJobsWithMeta(): Promise<AdapterResult> {
    const accounts = getBoardTokens(process.env.WORKABLE_BOARDS);
    return runAtsBoardAdapter<{ jobs?: WorkableJob[] }>(accounts, async (account) => ({
      res: await fetchJsonWithRetry<{ jobs?: WorkableJob[] }>(
        `https://apply.workable.com/api/v1/widget/accounts/${account}`
      ),
      map: (data) => {
        const items = Array.isArray(data?.jobs) ? data.jobs.slice(0, 20) : [];
        const out: NormalizedJob[] = [];
        for (const j of items) {
          if (!j?.shortcode || !j?.title) continue;
          const url = isSafeHttpUrl(j.application_url)
            ? j.application_url!
            : isSafeHttpUrl(j.url)
            ? j.url!
            : null;
          if (!url) continue;
          const desc = stripHtml(j.description || j.title);
          const loc = [j.city, j.country].filter(Boolean).join(", ") || null;
          const locInfo = classifyJobLocation(loc, Boolean(j.telecommuting));
          out.push({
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
        return out;
      },
    }));
  },
  async fetchJobs(): Promise<NormalizedJob[]> {
    const res = await this.fetchJobsWithMeta!();
    if (res.status === "ERROR") throw new Error(res.error ?? "Workable request failed");
    return res.jobs;
  },
};

export const smartRecruitersAdapter: JobSourceAdapter = {
  name: "SMARTRECRUITERS",
  async fetchJobsWithMeta(): Promise<AdapterResult> {
    const companies = getBoardTokens(process.env.SMARTRECRUITERS_BOARDS);
    return runAtsBoardAdapter<{ content?: SmartRecruitersPosting[] }>(companies, async (company) => ({
      res: await fetchJsonWithRetry<{ content?: SmartRecruitersPosting[] }>(
        `https://api.smartrecruiters.com/v1/companies/${company}/postings?limit=20`
      ),
      map: (data) => {
        const items = Array.isArray(data?.content) ? data.content.slice(0, 20) : [];
        const out: NormalizedJob[] = [];
        for (const j of items) {
          if (!j?.id || !j?.name) continue;
          const url = `https://jobs.smartrecruiters.com/${company}/${j.id}`;
          const loc = [j.location?.city, j.location?.country].filter(Boolean).join(", ") || null;
          const locInfo = classifyJobLocation(loc, Boolean(j.location?.remote));
          out.push({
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
        return out;
      },
    }));
  },
  async fetchJobs(): Promise<NormalizedJob[]> {
    const res = await this.fetchJobsWithMeta!();
    if (res.status === "ERROR") throw new Error(res.error ?? "SmartRecruiters request failed");
    return res.jobs;
  },
};
