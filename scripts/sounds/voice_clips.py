import soundfile as sf, numpy as np, json
from kokoro_onnx import Kokoro
k = Kokoro('/tmp/kok/kokoro-v1.0.int8.onnx', '/tmp/kok/voices-v1.0.bin')
EN = [('hello','Hello friends!'),('lets-draw',"Let's draw!"),('lets-colour',"Let's colour!"),('wow','Wow!'),('great-job','Great job!'),('well-done','Well done!'),('yay','Yay!'),('super','Super!'),('so-pretty','So pretty!'),('look','Look at that!'),('what-colour','What colour is this?'),('guess','Can you guess?'),('oops','Oops!'),('try-again','Try again!'),('you-did-it','You did it!'),('bye','Bye bye! See you next time!')]
HI = [('hello','नमस्ते दोस्तों!'),('lets-draw','चलो ड्रॉ करें!'),('lets-colour','चलो रंग भरें!'),('wow','वाह!'),('great-job','बहुत बढ़िया!'),('well-done','शाबाश!'),('yay','हुर्रे!'),('super','सुपर!'),('so-pretty','कितना सुंदर!'),('look','देखो!'),('what-colour','यह कौन सा रंग है?'),('guess','बताओ, क्या है?'),('oops','अरे!'),('try-again','फिर से कोशिश करो!'),('you-did-it','तुमने कर दिखाया!'),('bye','बाय बाय! फिर मिलेंगे!')]
meta = {}
for lang, lines, voice, accent in [('en', EN, 'af_heart', 'en-us'), ('hi', HI, 'hf_alpha', 'hi')]:
    for id_, text in lines:
        a, sr = k.create(text, voice=voice, speed=.95, lang=accent)
        a = np.asarray(a, np.float32); th = np.abs(a).max() * .02; nz = np.where(np.abs(a) > th)[0]
        a = a[max(0, nz[0] - int(.03*sr)): nz[-1] + int(.08*sr)]
        a = a / np.abs(a).max() * .85
        sf.write(f'/tmp/out/voice/{lang}/{id_}.wav', a, sr)
        meta[f'{lang}/{id_}'] = round(len(a) / sr, 2)
print(json.dumps(meta))
