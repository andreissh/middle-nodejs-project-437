.PHONY: install build start lint test contract migrate seed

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

migrate:
	npm run migrate

seed:
	npm run seed
