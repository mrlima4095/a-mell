#!/usr/bin/env python3
"""Development entry point. Installed users run `mell --serve` instead."""
from mell.server import app, serve

if __name__ == "__main__":
    serve()
