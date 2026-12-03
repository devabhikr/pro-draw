# Makes fake-piper.onnx: same inputs and output as a Piper voice, 0.1 s of tone per sound. For tests only.
import onnx
from onnx import helper as h, TensorProto as T
nodes = [
  h.make_node('Cast', ['input'], ['f'], to=T.FLOAT),
  h.make_node('Tile', ['f', 'rep'], ['t']),
  h.make_node('Mul', ['t', 'k'], ['m']),
  h.make_node('Sin', ['m'], ['s']),
  h.make_node('Mul', ['s', 'amp'], ['a']),
  h.make_node('Reshape', ['a', 'shape'], ['output']),
]
inits = [
  h.make_tensor('rep', T.INT64, [2], [1, 2205]),
  h.make_tensor('k', T.FLOAT, [], [0.37]),
  h.make_tensor('amp', T.FLOAT, [], [0.3]),
  h.make_tensor('shape', T.INT64, [3], [1, 1, -1]),
]
g = h.make_graph(nodes, 'fake_piper',
  [h.make_tensor_value_info('input', T.INT64, [1, 'n']), h.make_tensor_value_info('input_lengths', T.INT64, [1]), h.make_tensor_value_info('scales', T.FLOAT, [3])],
  [h.make_tensor_value_info('output', T.FLOAT, [1, 1, 'len'])], inits)
m = h.make_model(g, opset_imports=[h.make_opsetid('', 13)])
m.ir_version = 8
onnx.checker.check_model(m)
onnx.save(m, 'fake-piper.onnx')
