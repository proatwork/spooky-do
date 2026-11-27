# Setting the setup code

A fresh deployment has no accounts. The first person to enter the **setup code** on the setup
screen creates the first account, and that account becomes the deployment admin. The setup code
is a secret you choose and set on the Worker before anyone opens the deployment.

Until a setup code is set, the setup screen only says that one is missing, and nobody can create
an account.

## Set the code before claiming

The Worker also needs its two required secrets, `AUTH_SECRET` and `SECRETS_KEY` (32+ random
bytes each), set the same way with `wrangler secret put`; it won't start without them.

Pick a long random value for the setup code, for example with `openssl rand -base64 24`. Then,
from `apps/server`:

```sh
cd apps/server
npx wrangler secret put SETUP_CODE
```

Wrangler prompts for the value, so it doesn't end up in your shell history. Open the deployment,
enter the code on the setup screen, and fill in your name, email and password.

## Replace a lost or leaked code

As long as the deployment isn't claimed yet, you can replace the code by setting the secret
again:

```sh
cd apps/server
npx wrangler secret put SETUP_CODE
```

The new value takes effect right away and the old code stops working. Replacing the code needs
deploy access to the Worker. It can't be done from the web UI.

## The product never shows the code

The setup code is never printed, shown on any page, returned by the API or written to the logs.
The server only compares what was entered with the secret, in constant time. If you lose the
code, replace it as described above; there's no way to read it back.

## After claiming

Once the first account exists, the code is useless: entering it again is refused and the setup
screen sends everyone to the sign-in page. You can leave the secret in place or delete it with
`npx wrangler secret delete SETUP_CODE`.

## Local development

For `wrangler dev`, put the code in `apps/server/.dev.vars` instead of using `wrangler secret`:

```sh
cd apps/server
cp .dev.vars.example .dev.vars
```

Then, in `.dev.vars`:

- fill `AUTH_SECRET` and `SECRETS_KEY` with the output of `openssl rand -base64 32` each; the
  Worker refuses to start while either is empty or too short;
- set `SETUP_CODE=` to any value.

Restart `wrangler dev` after changing `.dev.vars`. Leave `SETUP_CODE` empty, or remove the line,
to see the "no setup code" screen. Never commit `.dev.vars`.
