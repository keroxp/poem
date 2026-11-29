.PHONY: test build
test:
	npm --prefix web-editor test

build:
	./scripts/build-app.sh
