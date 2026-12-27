FROM node:22-bookworm-slim AS frontend
WORKDIR /source
COPY package.json package-lock.json ./
RUN npm ci --include=dev
COPY index.html vite.config.js ./
COPY src/ ./src/
COPY public/ ./public/
# Render supplies this public OAuth client ID at build time.
ARG VITE_GOOGLE_CLIENT_ID
ENV VITE_GOOGLE_CLIENT_ID=${VITE_GOOGLE_CLIENT_ID}
ARG VITE_KOTOBA_SERVER_LANGUAGE
ENV VITE_KOTOBA_SERVER_LANGUAGE=${VITE_KOTOBA_SERVER_LANGUAGE}
RUN npm run build

FROM mcr.microsoft.com/dotnet/sdk:10.0 AS backend
WORKDIR /source
COPY backend/Directory.Build.props ./
COPY backend/src/Kotoba.Api/Kotoba.Api.csproj src/Kotoba.Api/
COPY backend/src/Kotoba.Core/Kotoba.Core.csproj src/Kotoba.Core/
COPY backend/src/Kotoba.Infrastructure/Kotoba.Infrastructure.csproj src/Kotoba.Infrastructure/
COPY backend/src/Kotoba.Import/Kotoba.Import.csproj src/Kotoba.Import/
RUN dotnet restore src/Kotoba.Api && dotnet restore src/Kotoba.Import
COPY backend/src/ ./src/
RUN dotnet publish src/Kotoba.Api -c Release --no-restore -p:UseAppHost=false -o /publish/api \
    && dotnet publish src/Kotoba.Import -c Release --no-restore -p:UseAppHost=false -o /publish/import

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
WORKDIR /app
COPY --from=backend /publish/api ./
COPY --from=backend /publish/import ./import/
COPY --from=frontend /source/dist ./wwwroot/
EXPOSE 8080
USER $APP_UID
ENTRYPOINT ["/bin/sh", "-c", "dotnet import/Kotoba.Import.dll migrate && exec dotnet Kotoba.Api.dll"]
