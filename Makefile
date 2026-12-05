.PHONY: test build dev
test:
	npm test

build:
	./scripts/build-app.sh

dev:
	npm run dev
