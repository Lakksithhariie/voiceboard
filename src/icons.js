// Which small picture belongs on a box, read from its words, so the model never has to
// spend time on it. Each icon is one image element, tinted like the box it sits in.
import DATA from './icon-data.js'

// Products first: "Postgres orders" is Postgres, not just any database.
const PRODUCTS = [
  ['postgresql', 'postgres(ql)?|aurora'], ['redis', 'redis|elasticache|valkey'], ['apachekafka', 'kafka|msk'], ['rabbitmq', 'rabbit ?mq'], ['mongodb', 'mongo( ?db)?|documentdb'], ['mysql', 'mysql|mariadb'], ['sqlite', 'sqlite'],
  ['googlebigquery', 'big ?query'], ['googleanalytics', 'google analytics'], ['githubactions', 'github actions'], ['googlegemini', 'gemini'], ['googlecloud', 'google cloud|gcp|cloud run'], ['googlechrome', 'chrome'], ['claude', 'claude'], ['nextdotjs', 'next\\.?js'], ['nodedotjs', 'node\\.?js'],
  ['apacheairflow', 'airflow'], ['apachespark', 'spark'], ['apacheflink', 'flink'], ['kubernetes', 'kubernetes|k8s|eks|gke'], ['docker', 'docker|ecr'], ['kong', 'kong'], ['flydotio', 'fly\\.io'], ['huggingface', 'hugging ?face'],
  ...'supabase firebase vercel cloudflare nginx stripe github gitlab anthropic langchain langgraph auth0 okta clerk discord notion figma graphql elasticsearch snowflake databricks grafana prometheus datadog sentry terraform jenkins clickhouse duckdb temporal posthog mixpanel shopify paypal linear jira zendesk hubspot ollama qdrant milvus razorpay resend netlify render railway metabase keycloak neo4j planetscale minio whatsapp telegram gmail intercom'.split(' ').filter((n) => n !== 'linear' && n !== 'render' && n !== 'notion' && n !== 'temporal' && n !== 'resend').map((n) => [n, n]),
]
const THINGS = [
  ['square-function', 'lambda|serverless functions?|cloud functions?'], ['bucket', 's3|gcs|blob storage|object stor(e|age)|bucket|r2'], ['list-ordered', 'sqs|queue|backlog|dead letter|dlq|job queue'], ['radio', 'sns|event ?bridge|event bus|pub ?/?sub|broker|topic|stream(ing)?|kinesis'],
  ['zap', 'cache|cdn|cloud ?front|edge cache'], ['split', 'load balancer|alb|elb|nlb|router'], ['shield-check', 'cognito|waf|firewall|guardrails?|moderation|fraud( check)?|verif(y|ied|ication)|validat(e|ion)|compliance'],
  ['lock', 'auth(entication|orization)?( service)?|oauth|iam|permissions?'], ['log-in', 'log ?in|sign ?in|sso'], ['key-round', 'api keys?|secrets?|kms|vault|tokens?( service)?'],
  ['plug', 'api gateway|gateway|graphql api|rest api|public api|webhooks?|integrations?|connector'],
  ['boxes', 'vector (db|database|store|index)|pinecone|weaviate|chroma|pgvector|embeddings?( store| index)?'], ['brain', 'llm|language model|gpt[- \\w.]*|openai|bedrock|model|inference|classifier|embed(ding)? model|embed (query|question|chunks|documents?)'], ['bot', 'agents?|chat ?bot|copilot|assistant'],
  ['chart-column', 'dashboards?|analytics|report(s|ing)?|metrics( layer| store)?|bi tool|looker|tableau'], ['activity', 'monitoring|cloudwatch|observability|logs?|tracing|alerts?'],
  ['database', 'database|db|dynamo ?db|rds|data ?store|sql|warehouse|data lake|redshift|cassandra|storage'],
  ['smartphone', 'mobile( app| client)?|ios( app)?|android( app)?|phone app'], ['monitor', 'web( app| client| ui)?|browser|frontend|front end|spa|admin panel|website|client'], ['headset', 'support( team| agent)?|help ?desk|customer service'],
  ['credit-card', 'payments?( service| provider| gateway)?|checkout|billing|charge( card)?|pay'], ['receipt', 'invoices?|receipts?|refunds?'], ['shopping-cart', 'cart|basket|orders?( service| placed)?'], ['truck', 'shipping|shipments?|delivery|courier|ship(ped)?|dispatch(ed)?'], ['package', 'products?( service| catalog)?|inventory|catalog|fulfil+ment|pack(ed|ing)?'],
  ['mail', 'e-?mails?( service| sent)?|ses|sendgrid|newsletter'], ['message-square', 'sms|chat|slack|messages?|twilio'], ['bell', 'notif(y|ications?)( service)?|push( notifications?)?|reminders?'],
  ['calendar', 'calendar|bookings?|schedul(e|er|ing)|appointments?'], ['clock', 'cron( job)?|timer|scheduled job'], ['search', 'search( service| index)?|retriev(e|er|al)( chunks| documents)?|vector search|algolia'],
  ['workflow', 'orchestrat(or|ion)|step functions?|workflow( engine)?|pipeline'], ['cpu', 'workers?|ec2|compute|gpu|background jobs?|processor|transcoder'], ['container', 'containers?|ecs|fargate|cluster'], ['server', 'servers?|backend|api( server| service)?|service|microservice|monolith'],
  ['scissors', 'chunk(er|ing)?|split documents?|trim'], ['filter', 'filter(ing)?|dedup(licate|e)?|clean(ing)?|re-?rank(er|ing)?'], ['file-text', 'documents?|docs|pdfs?|files?|contract|policy|source docs'], ['image', 'images?|photos?|thumbnails?|media'], ['video', 'videos?|recordings?'], ['mic', 'microphone|voice|speech( to text)?|audio|transcri(be|ption)'],
  ['git-branch', 'git|repo(sitory)?|merge|pull request'], ['rocket', 'deploy(ment|ed)?|release|launch|ship it'], ['flask-conical', 'tests?|experiments?|a/b test|qa|staging'], ['bug', 'bugs?|errors?|crash'], ['globe', 'internet|dns|route ?53|domain'],
  ['users', 'customers|users|team|members|audience'], ['user', 'user|customer|visitor|shopper|patient|driver|admin|person|employee|manager'], ['building', 'company|office|bank|vendor|supplier'], ['banknote', 'finance|revenue|payout|cash'], ['settings', 'config(uration)?|settings|rules engine'], ['sparkles', 'answer|generated? (answer|response)|ai summary'],
]
const RULES = [...PRODUCTS, ...THINGS].map(([name, words]) => [name, new RegExp(`(^|[^a-z0-9])(${words})(?![a-z0-9])`, 'i')])

// The name on the first line decides. The detail under it only when the name says nothing.
export function iconFor(label) {
  const [first, ...rest] = String(label || '').split('\n').map((l) => l.trim()).filter(Boolean)
  if (!first) return null
  const find = (text, rules = RULES) => { let best = null; for (const [name, re] of rules) { const m = re.exec(text); if (m) { best = name; break } } return best }
  return find(first) || find(rest.join(' '), RULES.slice(0, PRODUCTS.length))
}

const url = (name, ink) => { const [solid, inside] = DATA[name]; return `data:image/svg+xml;base64,${btoa(`<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 24 24" ${solid ? `fill="${ink}"` : `fill="none" stroke="${ink}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"`}>${inside}</svg>`)}` }
export const iconFile = (name, ink) => `icon_${name}_${ink.slice(1)}`
export const known = (name) => name in DATA

// The pictures these elements need and the board does not have yet.
export function iconFiles(elements, have = {}) {
  const out = new Map()
  for (const e of elements) {
    const m = e.type === 'image' && !e.isDeleted && !have[e.fileId] && !out.has(e.fileId) && /^icon_([\w-]+?)_([0-9a-f]{6})$/.exec(e.fileId || '')
    if (m && known(m[1])) out.set(e.fileId, { id: e.fileId, mimeType: 'image/svg+xml', dataURL: url(m[1], `#${m[2]}`), created: 1700000000000 })
  }
  return [...out.values()]
}
