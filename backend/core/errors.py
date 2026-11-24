"""Typed API errors."""

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


def _body(code: str, message: str) -> dict[str, dict[str, str]]:
    return {"error": {"code": code, "message": message}}


def install(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    async def _api_error(_: Request, exc: ApiError) -> JSONResponse:
        return JSONResponse(status_code=exc.status, content=_body(exc.code, exc.message))

    # Never echo the submitted values back (they may contain an MPIN).
    @app.exception_handler(RequestValidationError)
    async def _invalid(_: Request, exc: RequestValidationError) -> JSONResponse:
        errs = exc.errors()
        rule = next((e for e in errs if e.get("type") == "value_error"), None)
        if rule is not None:
            # our own validators (e.g. strategy rules) explain the problem themselves
            text = str(rule.get("msg", "")).removeprefix("Value error, ")
            msg = text[:1].upper() + text[1:200]
        else:
            fields = sorted({str(e["loc"][-1]) for e in errs if e.get("loc")})
            msg = "Please check: " + ", ".join(fields) if fields else "Invalid request."
        return JSONResponse(status_code=422, content=_body("invalid_input", msg))
