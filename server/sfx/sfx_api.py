"""Serve text-to-audio inference using the cached Stable Audio 3 Small SFX model."""

from io import BytesIO
from threading import Lock

import soundfile as sf
from fastapi import FastAPI, Response
from pydantic import BaseModel, Field
from stable_audio_3 import StableAudioModel

app = FastAPI()
model = StableAudioModel.from_pretrained("small-sfx")
generation_lock = Lock()


class SfxRequest(BaseModel):
    prompt: str = Field(min_length=1, max_length=1000)
    duration: float = Field(default=3, ge=0.1, le=120)


@app.post("/sfx")
def generate_sfx(request: SfxRequest) -> Response:
    # The model seeds PyTorch's global RNG during generation.
    with generation_lock:
        audio = model.generate(
            prompt=request.prompt,
            duration=request.duration,
            sample_size=model.model_config["sample_size"],
        )
        samples = audio[0].cpu().numpy().T

    with BytesIO() as wav:
        sf.write(wav, samples, model.model.sample_rate, format="WAV", subtype="PCM_16")
        return Response(wav.getvalue(), media_type="audio/wav")
