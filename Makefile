.PHONY: format lint
format:
	xcrun swift-format format --in-place --recursive Package.swift Sources

lint:
	xcrun swift-format lint --strict --recursive Package.swift Sources
