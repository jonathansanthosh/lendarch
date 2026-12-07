"""LendArch document intelligence.

Reads Tier 2 uploads (bank statements, paystubs, W-2s, IRS transcripts) with
deterministic code first. Every figure it returns is printed on the page, and
every figure carries the page and box it came from.

Pipeline:  load pages -> words -> lines -> classify -> parse -> self-check
"""

from .api_core import extract_file  # noqa: F401

__version__ = "1.0.0"
