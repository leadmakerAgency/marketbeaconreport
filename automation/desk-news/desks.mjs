// Settings for each news desk. A new desk = a new entry here, then rebuild.
// `feeds` were tested on 25 Dec 2026: the feed opens, robots.txt allows Claude, and article pages can be read.

export const DESKS = {
  stocks: {
    desk: "stocks", // tag used in the post file
    name: "Stocks",
    workflow: "MBR stocks news",
    logTab: "Stocks news log",
    cron: "0 6 * * 1-5", // weekdays 06:00 New York time
    companyRankMax: 600, // US companies: only the 600 largest listed
    foreignRankMax: 1000, // foreign companies that report to the SEC (form 6-K)
    maxFilings: 80,
    feeds: [
      { label: "US Federal Reserve", url: "https://www.federalreserve.gov/feeds/press_monetary.xml" },
      { label: "US Bureau of Labor Statistics", url: "https://www.bls.gov/feed/cpi.rss" },
      { label: "US Bureau of Labor Statistics", url: "https://www.bls.gov/feed/empsit.rss" },
      { label: "US Bureau of Economic Analysis", url: "https://apps.bea.gov/rss/rss.xml" },
      { label: "Bank of Canada", url: "https://www.bankofcanada.ca/content_type/press-releases/feed/" },
      { label: "Statistics Canada", url: "https://www150.statcan.gc.ca/n1/rss/dai-quo/0-eng.atom", only: "consumer price index|labour force survey|gross domestic product|retail trade|international merchandise trade" },
      { label: "European Central Bank", url: "https://www.ecb.europa.eu/rss/press.html", only: "monetary policy decision|interest rate|inflation|projections|financial stability review" },
    ],
    prompt: {
      DESK: "Stocks",
      COVERS: "large listed companies outside technology and mining (banks, energy, health, retail, industry, consumer goods), and the official economic news that moves share markets: interest rates, inflation, jobs and growth in the United States, Canada and the euro area",
      PREFER: `- Quarterly or annual results of a large, well-known company, or a changed forecast.
- A takeover, merger, or the sale of a large business.
- A large share buyback or a real change in the dividend (not a routine, unchanged quarterly dividend).
- A new chief executive or finance chief at a well-known company.
- An interest rate decision, or inflation, jobs or growth figures, for the US, Canada or the euro area.`,
      LEAVE: "Technology companies (chips, computers, software, internet) belong to our Technology desk and miners to our Mining desk: skip stories that are mainly about them.",
      JARGON: "adjusted earnings, basis point, free cash flow, share buyback",
      KEYWORDS: `"capital one cars.com acquisition", "us inflation november 2026"`,
      IMAGE: `"a busy container port at sunrise, cranes loading a cargo ship" or "a quiet bank branch counter with morning light"`,
    },
  },
  tech: {
    desk: "tech",
    name: "Technology",
    workflow: "MBR tech news",
    logTab: "Tech news log",
    cron: "0 7 * * 1-5", // weekdays 07:00 New York time
    companyRankMax: 1500, // fewer tech companies report each day, so look further down the list
    foreignRankMax: 1500,
    maxFilings: 160,
    feeds: [
      { label: "Nvidia", ticker: "NASDAQ:NVDA", url: "https://nvidianews.nvidia.com/releases.xml" },
      { label: "AMD", ticker: "NASDAQ:AMD", url: "https://ir.amd.com/news-events/press-releases/rss" },
      { label: "Intel", ticker: "NASDAQ:INTC", url: "https://www.intc.com/news-events/press-releases/rss" },
      { label: "Microsoft", ticker: "NASDAQ:MSFT", url: "https://news.microsoft.com/source/feed/" },
      { label: "Apple", ticker: "NASDAQ:AAPL", url: "https://www.apple.com/newsroom/rss-feed.rss" },
      { label: "Google", ticker: "NASDAQ:GOOGL", url: "https://blog.google/rss/" },
      { label: "Meta", ticker: "NASDAQ:META", url: "https://about.fb.com/news/feed/" },
      { label: "Amazon", ticker: "NASDAQ:AMZN", url: "https://www.aboutamazon.com/news/feed" },
      { label: "IBM", ticker: "NYSE:IBM", url: "https://newsroom.ibm.com/announcements?pagetemplate=rss" },
      { label: "Dell Technologies", ticker: "NYSE:DELL", url: "https://investors.delltechnologies.com/rss/news-releases.xml" },
      { label: "SK hynix", ticker: "NASDAQ:SKHY", url: "https://news.skhynix.com/feed/" },
      { label: "SAP", ticker: "NYSE:SAP", url: "https://news.sap.com/feed/" },
    ],
    prompt: {
      DESK: "Technology",
      COVERS: "listed technology companies: chips, data centres, AI spending, cloud, software, computers, internet platforms and telecoms",
      PREFER: `- Quarterly or annual results of a listed technology company, or a changed forecast.
- A takeover, merger, large contract or stock market listing in technology.
- Real money or capacity: new chip plants, data centres, power deals, AI spending plans.
- A new chief executive or finance chief at a well-known technology company.
- A security breach, large outage or product recall at a well-known technology company.
- Government rules or court decisions that change the business of a listed technology company.
- A major product or chip launch, only when it clearly matters to the company's business.`,
      LEAVE: "Skip how-to guides, yearly or monthly round-ups, customer stories, entertainment, small feature updates and opinion pieces. A post on a company blog is only fine when it reports a real event from the list above.",
      JARGON: "foundry, high-bandwidth memory, annual recurring revenue, capital expenditure",
      KEYWORDS: `"jabil first quarter results", "nuclear power data centre deal"`,
      IMAGE: `"a silicon wafer under clean-room light" or "a long data centre aisle with blue indicator lights"`,
    },
  },
};
