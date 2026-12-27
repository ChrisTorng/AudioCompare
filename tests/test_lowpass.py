import unittest
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import numpy as np
from scipy.signal import freqz
from prepare_lowpass_comparison import CUTOFFS, WIDTHS, RATE, filter_audio, kernel

class LowpassTests(unittest.TestCase):
    def test_frequency_response_and_alignment(self):
        t=np.arange(RATE*2)/RATE
        low=.4*np.sin(2*np.pi*440*t)
        x=np.stack([low+.1*np.sin(2*np.pi*15000*t),
                    low+.15*np.sin(2*np.pi*16000*t)],axis=1).astype(np.float32)
        for c in CUTOFFS:
            for mode,w in WIDTHS.items():
                with self.subTest(c=c,mode=mode):
                    taps=kernel(c,w)
                    np.testing.assert_allclose(taps,taps[::-1],atol=1e-12)
                    _,h=freqz(taps,worN=[440,c,15000],fs=RATE)
                    self.assertAlmostEqual(abs(h[0]),1,places=4)
                    self.assertAlmostEqual(abs(h[1]),.5,places=2)
                    self.assertLess(abs(h[2]),.01)
                    y=filter_audio(x,taps)
                    self.assertEqual(x.shape,y.shape)
                    self.assertLess(np.max(np.abs(y[2000:-2000]-low[2000:-2000,None])),.01)
if __name__=="__main__":
    unittest.main()
