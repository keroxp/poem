.PHONY: test build dev
test:
	npm --prefix web-editor test

build:
	./scripts/build-app.sh

dev:
	npm --prefix desktop run dev
