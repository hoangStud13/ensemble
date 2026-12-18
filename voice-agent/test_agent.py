"""Offline contract tests. No keys, audio or LiveKit connection needed."""
import unittest
from unittest.mock import AsyncMock

from agent import board_tools


class BoardToolsTest(unittest.IsolatedAsyncioTestCase):
    async def test_board_contract(self):
        rpc = AsyncMock(return_value='{"changed":true}')
        lookup, create, assign, priority, move, edit, rename = board_tools(rpc)
        await lookup("BIS-4")
        rpc.assert_awaited_with({"action": "lookup", "query": "BIS-4"})
        await create("Menu", "frontend", "high", "Felix")
        rpc.assert_awaited_with({"action": "create", "role": "frontend", "title": "Menu",
                                 "description": "", "priority": "high", "assignee": "Felix"})
        await assign("BIS-4", "me")
        rpc.assert_awaited_with({"action": "assign", "key": "BIS-4", "assignee": "me"})
        await priority("BIS-4", "medium")
        rpc.assert_awaited_with({"action": "priority", "key": "BIS-4", "priority": "medium"})
        await move("BIS-4", "qa")
        rpc.assert_awaited_with({"action": "move", "key": "BIS-4", "status": "qa"})
        await edit("BIS-4", "Navigation")
        rpc.assert_awaited_with({"action": "edit", "key": "BIS-4", "title": "Navigation",
                                 "description": "", "role": ""})
        await rename("Felix", "Max")
        rpc.assert_awaited_with({"action": "rename", "agent": "Felix", "name": "Max"})


if __name__ == "__main__":
    unittest.main()
