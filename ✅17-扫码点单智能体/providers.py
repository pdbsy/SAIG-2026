"""Server-only provider presets. Files select trusted routes, never arbitrary URLs."""
from dataclasses import dataclass, field
import os
import re
from urllib.parse import urlsplit


@dataclass(frozen=True)
class Profile:
    provider: str
    model: str
    secret: str = field(repr=False)
    base: str = field(repr=False)


BASES = {
    "saig": "https://llm.markyin.com/v1",
    "openai": "https://api.openai.com/v1",
    "deepseek": "https://api.deepseek.com",
    "qwen": "https://dashscope.aliyuncs.com/compatible-mode/v1",
    "anthropic": "https://api.anthropic.com/v1",
    "gemini": "https://generativelanguage.googleapis.com/v1beta",
}


class NotProvisioned(Exception):
    pass


def bind(data, env=None):
    """Import a capability name only. Credentials, vendor and model stay on the server."""
    if data not in ({"assistant":"local"}, {"assistant":"shop"}):
        raise ValueError()
    if data['assistant']=='local':
        return Profile('local','','','')
    if env is None:
        env = os.environ
    if env.get('SAIG17_PROVIDER')!='presets':
        raise NotProvisioned()
    provider=env.get('SAIG17_PRESET','')
    base=BASES.get(provider)
    if provider=='compatible':
        base=env.get('SAIG17_COMPAT_BASE','').rstrip('/')
        parts=urlsplit(base)
        if (parts.scheme!='https' or not parts.hostname or parts.username is not None
                or parts.password is not None or parts.query or parts.fragment):
            raise NotProvisioned()
    if not base or provider=='saig':
        raise NotProvisioned()
    model=env.get('SAIG17_PRESET_MODEL','')
    secret=env.get(f'SAIG17_{provider.upper()}_API_KEY','')
    if (not re.fullmatch(r'[\w.-][\w./:-]{0,119}',model,re.ASCII)
            or '..' in model or ('/' in model and provider=='gemini')
            or not re.fullmatch(r'[!-~]{1,512}',secret)
            or secret in (env.get('SAIG_API_KEY'),env.get('SAIG17_API_KEY'))
            or secret.lower().startswith('sk-cnact-')):
        raise NotProvisioned()
    return Profile(provider,model,secret,base)


def request(profile,prompt,question):
    url=urlsplit(profile.base)
    headers={'Content-Type':'application/json'}
    model=profile.model
    if profile.provider=='anthropic':
        suffix='/messages'
        headers.update({'x-api-key':profile.secret,'anthropic-version':'2023-06-01'})
        payload=dict(model=model,system=prompt,max_tokens=350,messages=[dict(role='user',content=question)])
    elif profile.provider=='gemini':
        suffix='/models/'+model+':generateContent'
        headers['x-goog-api-key']=profile.secret
        payload=dict(systemInstruction=dict(parts=[dict(text=prompt)]),
                     contents=[dict(role='user',parts=[dict(text=question)])],
                     generationConfig=dict(responseMimeType='application/json',maxOutputTokens=640))
    else:
        suffix='/chat/completions'
        headers['Authorization']='Bearer '+profile.secret
        payload=dict(model=model,messages=[dict(role='system',content=prompt),dict(role='user',content=question)])
        if profile.provider=='openai':
            payload.update(max_completion_tokens=800,store=False)
        elif profile.provider=='saig':
            payload.update(max_tokens=4096,temperature=0)
        else:
            payload.update(max_tokens=350,temperature=0)
    return url.netloc,url.path+suffix,headers,payload


def content(provider,data):
    if provider=='anthropic':
        return ''.join(p['text'] for p in data['content'] if p.get('type')=='text')
    if provider=='gemini':
        return ''.join(p['text'] for p in data['candidates'][0]['content']['parts'] if not p.get('thought'))
    return data['choices'][0]['message']['content']

