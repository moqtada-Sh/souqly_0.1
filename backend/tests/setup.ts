// Test defaults, applied before src/config.ts is imported. Real values from the shell or backend/.env
// still apply for the database (integration tests use the tunnel and skip when it is down).
process.env.NODE_ENV = 'test';
process.env.LOG_STDOUT = 'false';
process.env.LOG_LEVEL = 'info';
process.env.JWT_SECRET ??= 'test-secret-test-secret-test-secret-0123456789';
// X3: no Elasticsearch in the tests unless a test file sets it up itself (search-es.test.ts stubs fetch).
process.env.ES_PASSWORD ??= '';
process.env.SEARCH_ENGINE ??= 'mysql';
