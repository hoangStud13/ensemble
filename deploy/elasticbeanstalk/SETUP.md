# Elastic Beanstalk einrichten, mit Auto-Deploy bei jedem Push auf `main`

Ablauf: GitHub (`main`) → **CodePipeline** → **CodeBuild** (baut mit `buildspec.yml`) → **Elastic Beanstalk**.
Alles in **derselben AWS-Region** anlegen: `eu-north-1` (Europe, Stockholm).

## 1. EC2-Rolle anlegen (einmalig pro AWS-Account)

Die Server-Instanz von Beanstalk braucht eine Rolle. Wenn es `aws-elasticbeanstalk-ec2-role` schon gibt, diesen Schritt überspringen.

IAM → **Roles** → **Create role**
- Trusted entity: **AWS service**, Use case: **EC2**
- Policy: `AWSElasticBeanstalkWebTier`
- Name: `aws-elasticbeanstalk-ec2-role`

## 2. Beanstalk-Umgebung anlegen

Lokal einmal bauen: `npm run bundle:eb`. Das erzeugt `dist/ensemble-eb.zip` für die erste Version.

Elastic Beanstalk → **Create environment**

| Schritt | Einstellung |
|---|---|
| Environment tier | **Web server environment** |
| Application name | `ensemble` |
| Environment name | `ensemble-prod` (Domain frei wählbar, z. B. `ensemble-hackathon`) |
| Platform | **Node.js** → Branch **Node.js 22 running on 64bit Amazon Linux 2023** |
| Application code | **Upload your code**, Version `v1`, Datei `dist/ensemble-eb.zip` |
| Presets | **Single instance** |
| Service role | **Create and use new service role** |
| EC2 instance profile | `aws-elasticbeanstalk-ec2-role` |
| Networking | Standard-VPC, **Public IP address: aktiviert**, eine Subnetz-Auswahl reicht |
| Instance type | `t3.micro` oder `t3.small` |
| Environment properties | zunächst nichts nötig (EB setzt `PORT` selbst), danach siehe Abschnitt Persistenz |

**Submit**, nach ca. 5 Minuten ist die Umgebung grün. Unter der Domain (`http://…elasticbeanstalk.com`) sollte die Anmeldeseite der App laufen.

**Nicht ändern:** genau **eine** Instanz, kein Load Balancer mit mehreren Instanzen, kein Auto-Scaling.
Der Live-Zustand liegt im Arbeitsspeicher des Servers.

## Persistenz: S3-Bucket und Umgebungsvariablen

Ohne S3 liegen Projektdaten auf der Platte der Instanz und sind nach jedem Deploy weg. Mit `S3_BUCKET` speichert der Server alles in S3
(Schlüssel `users/…`, `sessions/…`, `invites/…`, `projects/<id>/…`).

**Bucket anlegen** (S3 → **Create bucket**): Region `eu-north-1`, Name z. B. `ensemble-data-<kennung>`, **Block all public access** aktiviert lassen.
Die gebauten Seiten liefert der Server selbst unter `/sites/<projektId>/` aus, der Bucket bleibt privat.

**IAM-Policy für die Instanzrolle** (IAM → Roles → `aws-elasticbeanstalk-ec2-role` → Add permissions → Create inline policy → JSON; `BUCKET` ersetzen):

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"],
      "Resource": "arn:aws:s3:::BUCKET/*"
    },
    {
      "Effect": "Allow",
      "Action": "s3:ListBucket",
      "Resource": "arn:aws:s3:::BUCKET"
    }
  ]
}
```

Der Server nimmt die Zugangsdaten aus der Instanzrolle, im Repo oder in den Variablen stehen keine Schlüssel.

**Umgebungsvariablen** (EB → Environment → **Configuration** → **Updates, monitoring, and logging** → **Environment properties**, oder per CLI):

| Variable | Pflicht | Bedeutung |
|---|---|---|
| `S3_BUCKET` | ja, für Persistenz | Bucket-Name. Ohne: Ordner `DATA_DIR` auf der Instanz |
| `S3_PREFIX` | nein | Ordner im Bucket, damit ein Bucket mehrere Umgebungen fasst |
| `XAI_API_KEY` | für echte Agenten | Grok API (xAI) |
| `XAI_MODEL` | nein | Modellname für Grok |
| `ANTHROPIC_API_KEY` | nein | Claude: springt ein, wenn Grok ausfällt; ohne `XAI_API_KEY` der einzige Anbieter |
| `AI_PROVIDER` | nein | Erzwingt einen Anbieter ohne Ersatz: `grok`, `claude` oder `none` (Demo-Lauf ohne KI) |
| `DATA_DIR` | nein | Nur ohne S3, Standard `data` |
| `AGENTS_DIR` | nein | Rollen-Definitionen, Standard `agents` (liegt im Bundle neben `server.js`) |

`AWS_REGION` setzt EB selbst; Standard im Code ist `eu-north-1`.

CLI (setzt die Werte und startet die Umgebung neu; Keys nicht in die Shell-History legen, besser die Konsole nutzen):

```bash
aws elasticbeanstalk update-environment --region eu-north-1 --environment-name ensemble-prod \
  --option-settings \
    Namespace=aws:elasticbeanstalk:application:environment,OptionName=S3_BUCKET,Value=BUCKET \
    Namespace=aws:elasticbeanstalk:application:environment,OptionName=XAI_API_KEY,Value=...
```

**Grenze:** Der Server hält den Live-Zustand (laufende Builds, SSE-Verbindungen) im Arbeitsspeicher. Mehrere Instanzen werden noch nicht unterstützt,
S3 macht die Daten nur dauerhaft, nicht skalierbar.

## nginx-Konfiguration (liegt im Bundle)

Das Bundle bringt unter `.platform/nginx/conf.d/elasticbeanstalk/` zwei Ergänzungen für den nginx von Beanstalk mit; sie landen im `server`-Block:

- `body-size.conf`: `client_max_body_size 3m`. Der nginx-Standard von 1 MB liegt unter der Grenze der API (2 MB beim Anlegen eines Projekts
  mit Kontext-Dokumenten, sonst 1 MB, siehe `backend/src/config/limits.ts`). Ändert sich dort eine Grenze, hier mitziehen.
- `sse.conf`: Der Event-Stream eines Projekts (`/api/projects/<id>/stream`) läuft ohne Pufferung und darf bis zu einer Stunde offen bleiben;
  der Server schickt alle 20 Sekunden ein Lebenszeichen.

Einen WebSocket gibt es nicht mehr; der Live-Zustand kommt per Server-Sent Events.

## 3. Pipeline: GitHub → Build → Deploy

CodePipeline → **Create pipeline** → **Build custom pipeline**

**Pipeline settings**
- Name: `ensemble-main`
- Execution mode: **Superseded** (ein neuer Push ersetzt einen noch laufenden Durchlauf)
- Service role: **New service role**

**Source**
- Provider: **GitHub (via GitHub App)**
- **Connect to GitHub** → Namen vergeben → **Install a new app** → auf GitHub die AWS-App für das Repo `ensemble` freigeben → **Connect**
- Repository: `<dein-github-user>/ensemble`, Branch: `main`
- Output artifact format: **CodePipeline default**
- Trigger: Standard lassen (startet bei jedem Push auf `main`)

**Build**
- Provider: **AWS CodeBuild** → **Create project**
  - Name: `ensemble-build`
  - Environment: **Managed image**, OS **Amazon Linux**, Runtime **Standard**, Image: neueste Version (`aws/codebuild/amazonlinux-x86_64-standard:5.0` oder neuer)
  - Service role: **New service role**
  - Buildspec: **Use a buildspec file** (liegt als `buildspec.yml` im Repo-Root)
  - **Continue to CodePipeline**

**Test:** überspringen

**Deploy**
- Provider: **AWS Elastic Beanstalk**
- Application: `ensemble`, Environment: `ensemble-prod`

**Create pipeline.** Der erste Durchlauf startet sofort mit dem aktuellen Stand von `main`.

## Danach

- Jeder Push auf `main` → Build (ca. 1–2 Min.) → Deploy (ca. 1–2 Min.). Während des Deploys verlieren alle kurz die Verbindung, das Frontend verbindet sich automatisch neu.
- Schlägt etwas fehl: CodePipeline zeigt die Stufe, die Logs stehen in CodeBuild (Build) bzw. Elastic Beanstalk → **Logs** (Server).
- Andere Branches werden nicht deployt.

## HTTPS (optional)

Die Beanstalk-Adresse läuft über HTTP. Für HTTPS: CloudFront → **Create distribution** → Origin = Beanstalk-Domain (HTTP only),
Viewer protocol **Redirect HTTP to HTTPS**, Cache policy **CachingDisabled**, Origin request policy **AllViewer**.
CloudFront reicht den Event-Stream durch (das Lebenszeichen alle 20 Sekunden liegt unter dem Origin-Timeout von 30 Sekunden); die Seite ist dann unter `https://…cloudfront.net` erreichbar.
