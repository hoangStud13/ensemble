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
| Environment properties | nichts nötig (EB setzt `PORT` selbst) |

**Submit**, nach ca. 5 Minuten ist die Umgebung grün. Unter der Domain (`http://…elasticbeanstalk.com`) sollte die Cursor-Seite laufen.

**Nicht ändern:** genau **eine** Instanz, kein Load Balancer mit mehreren Instanzen, kein Auto-Scaling.
Die Räume liegen im Arbeitsspeicher des Servers.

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
CloudFront reicht WebSockets durch; die Seite ist dann unter `https://…cloudfront.net` erreichbar.
