# Single image producing the api + worker binaries and bundling goose for
# schema migrations. docker-compose runs the same image with different commands.
FROM golang:1.25-alpine AS build
WORKDIR /src
RUN apk add --no-cache git
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -o /out/server ./apps/api/cmd/server \
 && CGO_ENABLED=0 go build -o /out/worker ./apps/worker/cmd/worker \
 && go install github.com/pressly/goose/v3/cmd/goose@v3.24.1 \
 && cp "$(go env GOPATH)/bin/goose" /out/goose

FROM alpine:3.20
RUN apk add --no-cache ca-certificates
WORKDIR /app
COPY --from=build /out/server /app/server
COPY --from=build /out/worker /app/worker
COPY --from=build /out/goose /usr/local/bin/goose
COPY db/migrations /app/db/migrations
EXPOSE 8080
CMD ["/app/server"]
