export type InstrumentClass =
  "bank_buy" | "bank_sell" | "exchange" | "fx" | "equity" | "crypto" | "index" | "rate";

export type Quote = {
  symbol: string;
  name: string;
  class: InstrumentClass;
  currency: string;
  sourceId: string;
  receivedAt?: string;
  pair?: string;
  asOf: string;
  price: number;
  prevPrice: number | null;
  changePct: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  volume: number | null;
};

export type HistoryPoint = {
  asOf: string;
  price: number;
};

export type NewsCategory = {
  id: string;
  title: string;
  confidence: number;
};

export type NewsItem = {
  bankIds: string[];
  bankTone?: Record<string, "pos" | "neg" | "neu">;
  topics: string[];
  id: number;
  sourceId: string;
  title: string;
  summary: string | null;
  url: string | null;
  publishedAt: string | null;
  sentiment: "pos" | "neu" | "neg";
  categories: NewsCategory[];
};

export type Conditions = {
  structured?: boolean;
  sourceTier?: string;
  disclosedSteps?: string;
  sourceList?: string;
  archived?: boolean;
  purpose?: string;
  aprMin?: number;
  regional?: boolean;
  insurance?: string;
  carState?: string;
  pledge?: boolean;
  support?: boolean;
  grace?: string;
  deferPrincipal?: boolean;
  studyMonths?: number;
  steps?: { days: number; rate: number }[];
  conflict?: boolean;
  forecast?: boolean;
  promoCap?: number;
  balanceCap?: number;
  review?: string;
  sourceDate?: string;
  tariffPage?: boolean;
  continuous?: boolean;
  effective?: number;
  expensesPct?: number;
  early?: string;
  capitalization?: string;
  payment?: string;
  newMoney?: boolean;
  newClient?: boolean;
  promoRule?: string;
  welcome?: number;
  promoMonths?: number;
  basis?: string;
  fees?: string;
  base?: number;
  validUntil?: string;
  refillOnly?: boolean;
  topUp?: boolean;
  withdraw?: boolean;
  apr?: number;
  aprOnly?: boolean;
  downPct?: number;
  openProgram?: boolean;
  unrestricted?: boolean;
  variable?: boolean;
};
export type SeriesUSD = "old" | "new" | "any" | "unknown";
export type ExchangeTier = { from: number; reverse: number; rate: number };
export type ExchangeOffer = {
  buyTiers?: ExchangeTier[];
  sellTiers?: ExchangeTier[];
  mode?: "cash" | "cashless";
  buySeries?: SeriesUSD;
  sellSeries?: SeriesUSD;
  address?: string;
  denomination?: string;
  condition?: string;
  banknoteTerms?: Record<string, string | number | boolean | null | undefined>;
  seriesNote?: string;
  office?: string;
  restricted?: boolean;
  min?: number;
  max?: number;
  limitCurrency?: string;
  region?: string;
  online?: boolean;
  branch?: boolean;
  restrictions?: string;
  url?: string;
  official?: string;
  quotedAt?: string;
  feeFixedRub?: number;
  feeFixed?: number;
  feeCurrency?: string;
  feeMin?: number;
  feeMax?: number;
  feeRounding?: "up" | "down" | "nearest";
  inputStep?: number;
  bank: string;
  code: string;
  buy: number;
  sell: number;
  feePct: number | null;
  source: string;
  receivedAt: string;
};
export type BankProduct = {
  activeBank?: boolean;
  superseded?: boolean;
  familyKey: string;
  bankKey: string;
  productKey: string;
  sourceId?: string;
  sourceUrl: string | null;
  updated: string;
  links: {
    official: string;
    application: string | null;
    terms: string | null;
    source: string;
    checked: string;
    branch_only: boolean | null;
  } | null;
  observations: { day: string; rate: number }[];
  conditions?: Conditions;
  id: number;
  bankName: string;
  productName: string;
  kind: "deposit" | "savings" | "loan" | "mortgage";
  rate: number;
  rateMin: number | null;
  rateMax: number | null;
  keyRate: number | null;
  spread: number | null;
  termMonths: number | null;
  termMonthsMax: number | null;
  termDays: number | null;
  termDaysMax: number | null;
  minAmount: number | null;
  maxAmount: number | null;
  currency: string;
  features: string | null;
};

export type AnalyticsEvent = {
  id: number;
  kind: string;
  symbol: string | null;
  title: string;
  detail: string | null;
  severity: "info" | "warn" | "high";
  score: number | null;
  ts: string;
};

export type SourceStatus = {
  id: string;
  name: string;
  kind: string;
  url: string;
  lastSuccess: string | null;
  candidates: number | null;
  rejected: number | null;
  lastFetchedAt: string | null;
  lastStatus: string | null;
  lastError: string | null;
  rowsWritten: number;
};

export type IngestInfo = {
  lastAt: string | null;
  sourcesOk: number;
  sourcesFail: number;
  rowsUpserted: number;
  notes: string | null;
};

export type Dashboard = {
  directory: {
    id: string;
    name: string;
    reg: string | null;
    legal: string | null;
    short: string | null;
    status: string | null;
    checked: string | null;
    inn: string | null;
    ogrn: string | null;
    site: string | null;
    aliases: string[];
    systemic: string | null;
    gross: number | null;
    previous: number | null;
    assetDate: string | null;
    assetSource: string | null;
    priorDate: string | null;
    succession: { label: string; url: string } | null;
    fxCount: number;
  }[];
  reportingDate: string;
  reportUpdated: string | null;
  profiles: Record<string, import("./score").Profile>;
  scoreHistory: { product: string; day: string; fps: number | null; benefit: number | null }[];
  generatedAt: string;
  ingest: IngestInfo;
  sources: SourceStatus[];
  keyRate: Quote | null;
  pulse: {
    score: number;
    label: string;
    detail: string;
    upCount: number;
    downCount: number;
    anomalyCount: number;
  };
  fx: Quote[];
  bankFx: Quote[];
  exchangeFx: Quote[];
  market: Quote[];
  crypto: Quote[];
  news: NewsItem[];
  banks: BankProduct[];
  dailyRates: { day: string; kind: BankProduct["kind"]; median: number; offers: number }[];
  exchangeHistory: {
    bank: string;
    terms?: { buyNew?: number; saleNew?: number };
    source: string;
    code: string;
    at: string;
    buy: number;
    sell: number;
    series: string | null;
    tariff?: string;
  }[];
  exchange: ExchangeOffer[];
  events: AnalyticsEvent[];
  history: Record<string, HistoryPoint[]>;
  stats: {
    quotePoints: number;
    newsCount: number;
    instrumentCount: number;
  };
};

export type UserAlert = {
  id: string;
  symbol: string;
  op: "gt" | "lt";
  value: number;
  enabled: boolean;
  createdAt: string;
};
