"""Fine-tunes a small open model with LoRA and answers the test questions."""

import hashlib
import os
from pathlib import Path

import torch
from datasets import Dataset
from peft import LoraConfig
from transformers import AutoModelForCausalLM, AutoTokenizer, TrainerCallback
from trl import DPOConfig, DPOTrainer, SFTConfig, SFTTrainer

MAX_TOKENS = 1024
MAX_ANSWER = 256
EPOCHS = 3


def source_of(name):
    """A copy in RETORT_MODELS wins, so a machine with no internet can train too."""
    local = Path(os.environ.get("RETORT_MODELS", "")) / name.split("/")[-1]
    return str(local) if (local / "config.json").is_file() else name


def as_prompt(tokenizer, text):
    # The same text is used to train and to test, so the model meets nothing new.
    return tokenizer.apply_chat_template(
        [{"role": "user", "content": text}],
        tokenize=False,
        add_generation_prompt=True,
        enable_thinking=False,
    )


@torch.inference_mode()
def ask(model, tokenizer, prompts, check):
    model.eval()
    tokenizer.padding_side = "left"
    order = sorted(range(len(prompts)), key=lambda i: len(prompts[i]))
    answers = [""] * len(prompts)
    for start in range(0, len(order), 8):
        check()
        batch = order[start : start + 8]
        inputs = tokenizer(
            [prompts[i] for i in batch],
            return_tensors="pt",
            padding=True,
            add_special_tokens=False,
        ).to(model.device)
        out = model.generate(
            **inputs,
            max_new_tokens=MAX_ANSWER,
            do_sample=False,
            temperature=None,
            top_p=None,
            top_k=None,
            pad_token_id=tokenizer.pad_token_id,
        )
        texts = tokenizer.batch_decode(out[:, inputs["input_ids"].shape[1] :], skip_special_tokens=True)
        for i, text in zip(batch, texts, strict=True):
            answers[i] = text.strip()
    return answers


def load(name):
    """Returns the tokenizer, the model, and whether it sits on a GPU."""
    gpu = torch.cuda.is_available()
    print(f"Using {torch.cuda.get_device_name() if gpu else 'the processor, which is much slower than a GPU'}", flush=True)
    source = source_of(name)
    tokenizer = AutoTokenizer.from_pretrained(source)
    if tokenizer.pad_token is None:
        tokenizer.pad_token = tokenizer.eos_token
    if gpu:
        dtype = torch.bfloat16 if torch.cuda.is_bf16_supported() else torch.float16
    else:
        dtype = torch.float32
    model = AutoModelForCausalLM.from_pretrained(source, dtype=dtype).to("cuda" if gpu else "cpu")
    return tokenizer, model, gpu


def learn(job, train, tests, out: Path, report, check):
    """Returns the answers before training, the answers after, and the weights' fingerprint."""
    tokenizer, model, gpu = load(job["baseModel"])
    check()

    questions = [as_prompt(tokenizer, t["prompt"]) for t in tests]
    before = ask(model, tokenizer, questions, check)

    class Report(TrainerCallback):
        def on_step_end(self, args, state, control, **_):
            report(state.global_step, state.max_steps)
            check()

    shared = dict(
        output_dir=str(out / "checkpoints"),
        num_train_epochs=EPOCHS,
        per_device_train_batch_size=2,
        gradient_accumulation_steps=4,
        gradient_checkpointing=gpu,
        lr_scheduler_type="cosine",
        bf16=model.dtype is torch.bfloat16,
        fp16=model.dtype is torch.float16,
        use_cpu=not gpu,
        max_length=MAX_TOKENS,
        logging_steps=5,
        save_strategy="no",
        report_to="none",
        seed=7,
    )
    lora = LoraConfig(r=16, lora_alpha=32, lora_dropout=0.05, target_modules="all-linear", task_type="CAUSAL_LM")
    end = tokenizer.eos_token
    if job["method"] == "dpo":
        rows = [
            {"prompt": as_prompt(tokenizer, t["prompt"]), "chosen": t["chosen"] + end, "rejected": t["rejected"] + end}
            for t in train
            if t.get("rejected") is not None
        ]
        make, args = DPOTrainer, DPOConfig(learning_rate=5e-5, **shared)
    else:
        rows = [{"prompt": as_prompt(tokenizer, t["prompt"]), "completion": t["chosen"] + end} for t in train]
        make, args = SFTTrainer, SFTConfig(learning_rate=2e-4, **shared)

    trainer = make(
        model=model,
        args=args,
        train_dataset=Dataset.from_list(rows),
        processing_class=tokenizer,
        peft_config=lora,
        callbacks=[Report()],
    )
    trainer.train()
    after = ask(trainer.model, tokenizer, questions, check)

    trainer.save_model(str(out))
    weights = hashlib.sha256((out / "adapter_model.safetensors").read_bytes()).hexdigest()
    return before, after, weights
