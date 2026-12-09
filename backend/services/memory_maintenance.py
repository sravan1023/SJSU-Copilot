"""Nightly cleanup using the service-role database RPC."""

import asyncio

from services.memory import rpc


if __name__ == "__main__":
    asyncio.run(rpc("memory_maintenance"))
