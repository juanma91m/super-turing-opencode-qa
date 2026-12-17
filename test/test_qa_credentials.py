"""Synthetic desktop and browser only. Never connect to a display or bus."""
from dataclasses import replace
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'adapters' / 'desktop'))
import qa_credentials as qa
import worker


class Desktop(unittest.TestCase):
    def test_pipe_alone_cannot_use_or_remove_an_account(self):
        with patch.dict(qa.os.environ, {}, clear=True), patch.object(worker, 'operate') as execute, \
                patch.object(worker.subprocess, 'Popen') as launch:
            for op in ['login', 'forget']:
                self.assertEqual(worker.run(dict(op=op, account=dict(project='synthetic', environment='lab',
                                                                     alias='sample', origin='https://example.invalid'))),
                                 'cancelled')
            execute.assert_not_called()
            launch.assert_not_called()

    def test_hidden_dialog_uses_only_desktop_environment(self):
        desktop = object.__new__(qa._Desktop)
        account = qa.Account('synthetic', 'lab', 'https://example.invalid', 'sample')
        with patch.dict(qa.os.environ, {'UNRELATED': 'fixture'}, clear=True), \
                patch.object(qa.subprocess, 'run') as run:
            self.assertIsNone(desktop.prompt(account, 'Field'))
            run.assert_not_called()
            qa.os.environ['DISPLAY'] = ':synthetic'
            run.return_value = SimpleNamespace(returncode=0, stdout=b'fixture-value\n')
            self.assertEqual(desktop.prompt(account, 'Field'), 'fixture-value')
            self.assertIn('--password', run.call_args.args[0])
            self.assertNotIn('UNRELATED', run.call_args.kwargs['env'])
            self.assertNotIn('fixture-value', str(run.call_args))
            run.return_value.returncode = 1
            self.assertIsNone(desktop.prompt(account, 'Field'))


class Accounts(unittest.TestCase):
    def setUp(self):
        self.account = qa.Account('synthetic', 'lab', 'https://example.invalid', 'sample')
        self.browser = Mock()
        self.browser.ready_origin.return_value = self.account.origin
        self.browser.submit_once.return_value = True
        self.confirm = Mock(return_value=True)
        factory = patch.object(qa, '_Desktop')
        self.factory = factory.start()
        self.addCleanup(factory.stop)
        self.desktop = self.factory.return_value
        self.desktop.prompt.side_effect = ['fixture-a', 'fixture-b']
        self.records = {}
        self.desktop.store.side_effect = lambda key, record: self.records.setdefault(key, record) == record
        self.desktop.lookup.side_effect = self.records.get
        self.desktop.remove.side_effect = lambda key: self.records.pop(key, None) is not None

    def operate(self, op, **changes):
        return qa.operate(replace(self.account, **changes), op, confirm=self.confirm, browser=self.browser)

    def test_separation_and_removal(self):
        self.assertEqual(self.operate('register'), 'stored')
        for change in [{'project': 'other'}, {'alias': 'other'}, {'environment': 'other'},
                       {'origin': 'https://example.invalid:8443'}]:
            self.browser.ready_origin.return_value = change.get('origin', self.account.origin)
            self.assertEqual(self.operate('login', **change), 'missing')
        self.browser.ready_origin.return_value = self.account.origin
        self.assertEqual(self.operate('login'), 'submitted')
        self.browser.submit_once.assert_called_once_with(self.account.origin, 'fixture-a', 'fixture-b')
        self.assertEqual(self.operate('forget'), 'removed')
        self.assertEqual(self.operate('login'), 'missing')
        self.assertEqual(self.confirm.call_count, 8)

    def test_cancel_before_keyring(self):
        self.confirm.return_value = 'yes'
        for action in ['register', 'login', 'forget']:
            self.assertEqual(self.operate(action), 'cancelled')
        self.assertEqual(self.operate('read'), 'blocked')
        self.factory.assert_not_called()

    def test_destination_changes(self):
        self.browser.ready_origin.return_value = 'https://other.invalid'
        self.assertEqual(self.operate('login'), 'blocked')
        self.factory.assert_not_called()
        self.assertEqual(self.operate('register'), 'stored')
        self.browser.ready_origin.side_effect = [self.account.origin, 'https://other.invalid']
        self.assertEqual(self.operate('login'), 'blocked')
        self.browser.submit_once.assert_not_called()

    def test_no_partial_write_or_invalid_submission(self):
        for fields in [['a', None], ['', 'b'], ['a', 'b\n']]:
            self.desktop.prompt.side_effect = fields
            self.assertEqual(self.operate('register'), 'cancelled')
        self.desktop.store.assert_not_called()
        self.records[self.account.key()] = ['x']
        self.assertEqual(self.operate('login'), 'blocked')
        self.browser.submit_once.assert_not_called()

    def test_backend_failure_and_uncertain_submission_are_opaque(self):
        self.assertEqual(self.operate('register'), 'stored')
        self.browser.submit_once.side_effect = RuntimeError('private fixture detail')
        self.assertEqual(self.operate('login'), 'unconfirmed')
        self.browser.submit_once.assert_called_once()
        self.factory.side_effect = RuntimeError('private fixture detail')
        self.assertEqual(self.operate('forget'), 'unconfirmed')

    def test_origin_validation(self):
        for origin in ['http://localhost:8765', 'http://[::1]', 'http://127.0.0.1']:
            replace(self.account, origin=origin)
        for origin in ['http://example.invalid', 'https://example.invalid/path', 'https://example.invalid:443',
                       'https://example.invalid:0', 'http://localhost.evil.invalid', 'https://x@example.invalid',
                       'https://example.invalid?', 'https://example.invalid#', 'https://127.1', 'https://0x7f000001']:
            with self.assertRaises(ValueError):
                replace(self.account, origin=origin)


if __name__ == '__main__':
    unittest.main()
