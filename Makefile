# OpenCRM developer Makefile.
# Host Go may be older than 1.25, so build/tidy/generate run inside a golang:1.25
# container by default. Set NATIVE=1 to use your local toolchain instead.

COMPOSE      := docker compose -f deploy/docker-compose.yml
GO_IMAGE     := golang:1.25-alpine
DB_URL       ?= postgres://opencrm:opencrm@localhost:5455/opencrm?sslmode=disable
# From inside the test container the running Postgres is reached via the docker host.
TEST_DSN     ?= postgres://opencrm:opencrm@host.docker.internal:5455/opencrm?sslmode=disable
DOCKER_GO    := docker run --rm -v $(CURDIR):/src -w /src -v opencrm-gomod:/go/pkg/mod -e GOFLAGS=-buildvcs=false $(GO_IMAGE)

ifdef NATIVE
GORUN :=
else
GORUN := $(DOCKER_GO)
endif

.PHONY: help up down logs ps tidy build test test-integration test-all test-web test-portal test-js test-e2e test-everything lint sqlc generate migrate-up migrate-down seed fmt

help: ## Show targets
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | sort | awk 'BEGIN{FS=":.*?## "}{printf "  \033[36m%-14s\033[0m %s\n",$$1,$$2}'

up: ## Build + start the full local stack
	$(COMPOSE) up --build -d
	@echo "API:      http://localhost:8080/docs"
	@echo "MailHog:  http://localhost:8025"
	@echo "MinIO:    http://localhost:9001"

down: ## Stop the stack (keep volumes)
	$(COMPOSE) down

clean: ## Stop the stack and remove volumes
	$(COMPOSE) down -v

logs: ## Tail all logs
	$(COMPOSE) logs -f

ps: ## Show stack status
	$(COMPOSE) ps

tidy: ## go mod tidy (writes go.sum)
	$(GORUN) sh -c "apk add --no-cache git >/dev/null && go mod tidy"

build: ## Compile all binaries
	$(GORUN) go build ./...

test: ## Run unit tests (DB-less; the CI path)
	$(GORUN) go test ./...

test-integration: ## Run DB integration tests (needs the stack up: make up)
	$(DOCKER_GO) sh -c "OPENCRM_TEST_DSN='$(TEST_DSN)' go test -tags=integration ./..."

test-all: test test-integration ## Run Go unit + integration tests

test-web: ## Run the admin UI (apps/web) Vitest suite
	cd apps/web && npm test

test-portal: ## Run the portal (apps/portal) Vitest suite
	cd apps/portal && npm test

test-js: test-web test-portal ## Run both frontend Vitest suites

test-e2e: ## Run Playwright E2E (auto-starts dev servers; needs the API up)
	cd e2e && npm test

test-everything: test-all test-js test-e2e ## Run every suite: Go unit + integration + JS + E2E

fmt: ## Format Go code
	$(GORUN) gofmt -w .

lint: ## Run go vet
	$(GORUN) go vet ./...

sqlc: ## Generate type-safe DB code
	docker run --rm -v $(CURDIR):/src -w /src sqlc/sqlc:latest generate

generate: sqlc ## Run all code generation

migrate-up: ## Apply DB migrations (host must reach localhost:5455)
	$(DOCKER_GO) sh -c "apk add --no-cache git >/dev/null && go run github.com/pressly/goose/v3/cmd/goose@v3.24.1 -dir db/migrations postgres '$(DB_URL)' up"

migrate-down: ## Roll back the last migration
	$(DOCKER_GO) sh -c "apk add --no-cache git >/dev/null && go run github.com/pressly/goose/v3/cmd/goose@v3.24.1 -dir db/migrations postgres '$(DB_URL)' down"

seed: ## Load sample data
	$(DOCKER_GO) sh -c "apk add --no-cache git >/dev/null && go run ./apps/migrate/cmd/migrate seed"
