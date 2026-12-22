import json
import threading
import unittest
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
from io import BytesIO
from unittest.mock import patch

from PIL import Image

from server.vlm import captions


def still(width=640, blank=False):
    image = Image.new("RGB", (width, 360), "#132538")
    if not blank:
        image.paste("white", (200, 100, 230, 130))
    data = BytesIO()
    image.save(data, "JPEG")
    return data.getvalue()


class CaptionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), captions.Captions)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.photo = still()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join()

    def call(
        self,
        photo=None,
        origin="http://127.0.0.1:8080",
        method="POST",
        path="/captions",
        mime="image/jpeg",
    ):
        connection = HTTPConnection(*self.server.server_address, timeout=3)
        try:
            connection.request(
                method,
                path,
                self.photo if photo is None else photo,
                {"Origin": origin, "Content-Type": mime},
            )
            response = connection.getresponse()
            self.assertEqual(response.getheader("Cache-Control"), "no-store")
            self.assertEqual(
                response.getheader("Access-Control-Allow-Origin"),
                origin if origin in captions.ORIGINS else None,
            )
            return response.status, response.read()
        finally:
            connection.close()

    def test_qwen_request_and_single_sentence(self):
        with patch.object(captions, "HTTPConnection") as model:
            response = model.return_value.getresponse.return_value
            response.status = 200
            response.read.return_value = json.dumps(
                {"choices": [{"message": {"content": "Stars fill the sky. More."}}]}
            )
            status, body = self.call()
            self.assertEqual(status, 200)
            self.assertEqual(json.loads(body), {"caption": "Stars fill the sky."})
            model.assert_called_once_with("127.0.0.1", 30001, timeout=40)
            method, path, data, _ = model.return_value.request.call_args.args
            self.assertEqual((method, path), ("POST", "/v1/chat/completions"))
            payload = json.loads(data)
            self.assertEqual(payload["model"], "Qwen/Qwen4-35B-A3B-FP8")
            self.assertFalse(payload["chat_template_kwargs"]["enable_thinking"])
            prompt, photo = payload["messages"][0]["content"]
            self.assertEqual(prompt["text"], captions.PROMPT)
            self.assertTrue(
                photo["image_url"]["url"].startswith("data:image/jpeg;base64,")
            )

    def test_preflight_and_bad_input_never_reach_model(self):
        with patch.object(captions, "describe") as model:
            self.assertEqual(
                self.call(origin="http://localhost:8080", method="OPTIONS")[0], 204
            )
            self.assertEqual(self.call(origin="https://example.org")[0], 403)
            self.assertEqual(self.call(path="/v1/chat/completions")[0], 404)
            self.assertEqual(self.call(mime="text/plain")[0], 415)
            self.assertEqual(self.call(b"broken")[0], 400)
            self.assertEqual(self.call(still(961))[0], 400)
            with patch.object(captions, "MAX_BYTES", 2):
                self.assertEqual(self.call()[0], 413)
            status, body = self.call(still(blank=True))
            self.assertEqual(status, 200)
            self.assertIn("too unclear", json.loads(body)["caption"])
            model.assert_not_called()

    def test_timeout_and_overload_release_slot(self):
        with captions.SLOT:
            self.assertEqual(self.call()[0], 429)
        with patch.object(captions, "describe", side_effect=TimeoutError):
            self.assertEqual(self.call()[0], 504)
        with patch.object(captions, "describe", side_effect=ConnectionError):
            self.assertEqual(self.call()[0], 502)

    def test_invalid_model_output(self):
        for invalid in [
            "",
            None,
            "Too short",
            "A long " * 60,
            "<think>hidden text</think>",
        ]:
            with self.assertRaises((TypeError, ValueError)):
                captions.sentence(invalid)
