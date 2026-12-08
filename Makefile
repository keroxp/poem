.PHONY: test build dev
test:
	pnpm test

build:
	./scripts/build-app.sh

dev:
	pnpm run dev
