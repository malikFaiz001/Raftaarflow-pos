"""Structured application logging configuration."""

import logging
import sys


def setup_logging(log_level: str = "INFO") -> None:
    """Configure structured logging format for standard output."""
    level = getattr(logging, log_level.upper(), logging.INFO)

    log_format = (
        "[%(asctime)s] [%(levelname)s] [%(name)s] %(message)s"
    )

    logging.basicConfig(
        level=level,
        format=log_format,
        datefmt="%Y-%m-%dT%H:%M:%SZ",
        handlers=[logging.StreamHandler(sys.stdout)],
        force=True,
    )

    # Silence overly verbose external loggers if needed
    logging.getLogger("uvicorn.access").setLevel(level)


logger = logging.getLogger("lumapos")
