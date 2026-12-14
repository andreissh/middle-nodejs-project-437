.PHONY: install build start lint test contract

install:
	npm ci

build:
	npm run build

start:
	npm start

lint:
	npm run lint

test:
	npm test

contract:
	npm run contract
