# Glossary

The UI, API, docs and plugin reference use these terms word for word (constitution XIII).

| Term | Meaning | Internal name |
|---|---|---|
| **Deployment** | One company's single installation of the product, on its own Cloudflare account. It is either unclaimed or claimed. | `deployment_state` |
| **Setup code** | A one-time secret (`SETUP_CODE`) the operator sets when deploying. Entering it claims an unclaimed deployment. The product never shows or logs it. | `SETUP_CODE` |
| **Deployment admin** | A person with Admin rights in every workspace, who also manages sign-in, company domains and users. | `user.role = 'deployment_admin'` |
| **Workspace** | A team or department inside the company, such as Engineering or HR. | better-auth `organization` |
| **Member** | A person who belongs to a workspace, with one role: Admin, Member or Viewer. Also the name of the middle role. | better-auth `member` |
| **Admin** (workspace) | Manages a workspace's members, roles, invitations and auto-join setting. | `member.role = 'admin'` |
| **Viewer** | Sees everything in a workspace but can't create, edit or comment. | `member.role = 'viewer'` |
| **Invitation** | A link that lets one person join a workspace with a role. It is pending, accepted, expired or **revoked**. | `invitation`; "revoked" is stored as `canceled` |
| **Company domain** | An email domain the deployment admin sets as the company's own, such as `acme.com`. | `deployment_settings.company_domains` |
| **Auto-join** | A workspace setting that adds people from the company domains on their first sign-in, with a default role. | `organization.auto_join_enabled` |
| **Domain enforcement** | The deployment-wide "Require company email domains" setting. | `deployment_settings.require_company_domains` |
| **Deactivated** | An account that can't sign in. Accounts are never deleted. | `user.banned = 1` |
| **Appearance** | How the app looks for one person: their theme and accent. It follows them to every device they sign in to. | `user.theme`, `user.accent`; `localStorage["ppm.appearance"]` |
| **Theme** | Light, Dark or Auto. Auto follows the device's light or dark setting. | `user.theme` (`light`, `dark`, `auto`); `<html data-theme>` |
| **Accent** | The colour of primary buttons, links, the current selection and focus rings, chosen from 8 tested presets. Never red. | `user.accent`; `<html data-accent>` |
