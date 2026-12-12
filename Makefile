.PHONY: test build dev
test:
	pnpm test

build:
	./scripts/build-app.sh

run:
	open ./.build/Poem.app

dev:
	pnpm run dev
