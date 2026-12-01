import importlib.util,subprocess
from pathlib import Path
from unittest.mock import patch,MagicMock
spec=importlib.util.spec_from_file_location('worker',Path(__file__).resolve().parents[1]/'tools/mac-song-studio/worker.py');w=importlib.util.module_from_spec(spec);spec.loader.exec_module(w)
connection=MagicMock();connection.socket='/tmp/test/control';connection.target='ofiras@glab.local';events=[]
with patch.object(w,'validate',side_effect=lambda c:c),patch.object(w,'SSH',return_value=connection),patch.object(w,'event',side_effect=lambda kind,**values:events.append(kind)),patch.object(w,'stage'),patch.object(w.subprocess,'run',return_value=subprocess.CompletedProcess([],0,'','')) as run,patch.object(w.time,'sleep',side_effect=KeyboardInterrupt):
 try:w.run({'action':'tunnel','target':'ofiras@glab.local','password':'test-only'})
 except KeyboardInterrupt:pass
 args=run.call_args.args[0];assert '-O' in args and 'forward' in args and 'ExitOnForwardFailure=yes' in args and '127.0.0.1:5081:127.0.0.1:5080' in args
 assert events==['tunnel-ready'];connection.close.assert_called_once()
connection.reset_mock()
with patch.object(w,'validate',side_effect=lambda c:c),patch.object(w,'SSH',return_value=connection),patch.object(w,'stage'),patch.object(w.subprocess,'run',return_value=subprocess.CompletedProcess([],255,'','Port occupied')):
 try:w.run({'action':'tunnel','target':'ofiras@glab.local'});raise AssertionError('accepted failed forwarding')
 except ValueError as e:assert 'port 5081' in str(e)
 connection.close.assert_called_once()
print('PASS loopback-only forwarding, fail-on-bind-error, ready event and connection cleanup on stop/error.')
