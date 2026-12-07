"""Exercise the local route and event forwarding with a stub ComfyUI server."""
import asyncio
import importlib
import json
from pathlib import Path
import sys
import time
import unittest
from types import ModuleType, SimpleNamespace as S
from unittest.mock import patch

class TestRoute(unittest.TestCase):
    def test_event_forward_and_history(self):
        handlers, forwarded = {}, []
        class Routes:
            def get(self, path):
                def register(fn): handlers[path]=fn;return fn
                return register
        server=S(routes=Routes(),sockets={'client':object(),'other':object()},send_sync=lambda *args:forwarded.append(args))
        pkg=ModuleType('_rdh_route_test');pkg.__path__=[str(Path(__file__).resolve().parents[1])]
        comfy=ModuleType('comfy');comfy.__path__=[]
        ps=S(virtual_memory=lambda:S(total=1000,available=200),swap_memory=lambda:S(used=50),Process=lambda:S(memory_info=lambda:S(rss=25)))
        modules={'_rdh_route_test':pkg,'server':S(PromptServer=S(instance=server)),'comfy':comfy,'comfy.model_management':S(get_torch_device=lambda:S(type='cpu')),'psutil':ps,'torch':S()}
        with patch.dict(sys.modules,modules):
            m=importlib.import_module('_rdh_route_test.performance');m.install_route();self.addCleanup(server._rdh_recorder.close)
            route=handlers['/rdh/performance/snapshot']
            def get(**q):return json.loads(asyncio.run(route(S(query=q))).text)
            self.assertTrue(get(client_id='client',monitor='1')['armed'])
            self.assertFalse(get(client_id='unknown',monitor='1')['armed'])
            server.send_sync('execution_start',{'prompt_id':'p'},'client')
            server.send_sync('executing',{'prompt_id':'p','node':'6'},'client')
            deadline=time.monotonic()+2
            while time.monotonic()<deadline and server._rdh_recorder.read('client')['count']<1:time.sleep(.01)
            server.send_sync('execution_success',{'prompt_id':'p'},'client')
            data=get(client_id='client',monitor='1',known_id='p')['run']
            self.assertEqual(data['status'],'Completed');self.assertGreaterEqual(data['count'],1);self.assertEqual(data['events'][0]['data']['node'],'6')
            self.assertEqual(len(forwarded),3);self.assertIsNone(get(client_id='other',monitor='0',prompt_id='p')['run'])
            self.assertEqual(get(client_id='client',monitor='1',known_id='p',after=str(data['count']))['run']['samples'],[])
