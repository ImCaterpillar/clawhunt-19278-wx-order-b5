FROM node:20-alpine
WORKDIR /app
COPY . /app
CMD ["node", "verifier/run_all.js"]
