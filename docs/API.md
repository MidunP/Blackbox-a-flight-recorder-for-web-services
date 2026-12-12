# Blackbox API

Error payloads across all endpoints use:

```json
{
  "error": {
    "code": "ERROR_CODE",
    "message": "Human-readable explanation",
    "details": null
  }
}
```

## Health

### `GET /api/health`

Verifies live database connectivity by pinging MongoDB.

- **200 OK**:

```json
{
  "status": "ok",
  "database": "connected",
  "uptimeSec": 12
}
```

- **503 Service Unavailable**: Returned with `code: "DATABASE_UNAVAILABLE"` when MongoDB is disconnected or unreachable.
