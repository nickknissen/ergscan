FROM node:24-slim
WORKDIR /app
# The server runs as `node`, so the files it reads must not keep a checkout's owner-only modes.
# `server/` is made first: COPY --chmod would give a directory it creates the same mode, without x.
RUN mkdir server /data && chown node:node /data
COPY --chmod=644 package.json package-lock.json ./
# The base image's own npm, npx, corepack and yarn are dropped once the dependencies are in:
# the server never runs them, and their bundled packages (tar, undici, glob) were most of the
# image's scanner findings.
RUN npm ci --omit=dev \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-v* \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg
COPY --chmod=644 server/sync.ts server/check.ts ./server/
USER node
EXPOSE 8787
# The `sync:serve` script, run by node itself since the image no longer has npm.
CMD ["node", "server/sync.ts"]
