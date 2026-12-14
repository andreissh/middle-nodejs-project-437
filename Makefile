.PHONY: install start lint test contract

install:
	npm ci

start:
	npm start

lint:
	npm run lint

test:
	npm test

contract:
	npm run contract
